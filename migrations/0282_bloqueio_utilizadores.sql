-- 0282: bloqueio administrativo de utilizadores
--  * um perfil inactivo deixa de operar em qualquer API/RPC;
--  * acting_user() passa a devolver null quando o actor está inactivo;
--  * políticas RESTRICTIVE bloqueiam escrita nas tabelas operacionais.

-- ===== 1. Actor autenticado e activo ---------------------------------------
create or replace function acting_user()
returns uuid language sql stable security definer set search_path = public as $$
  with actor as (
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid as id
  )
  select a.id
    from actor a
   where a.id is not null
     and exists (select 1 from public.profiles p where p.id = a.id and p.is_active)
$$;

create or replace function current_profile_is_active()
returns boolean language sql stable security definer set search_path = public as $$
  select public.acting_user() is not null
$$;

-- ===== 2. Regras que já existiam, agora com perfil activo ------------------
create or replace function master_can_operate(p_provider uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_provider and p.is_active)
     and coalesce((select balance from public.wallets where profile_id = p_provider), 0) > 0
     and coalesce((select platform_debt from public.wallets where profile_id = p_provider), 0) <= 0
     and (
       not app_setting_bool('master_min_balance_enforced', true)
       or coalesce((select balance from public.wallets where profile_id = p_provider), 0)
          >= coalesce(master_min_balance(), 0)
     )
$$;

create or replace function client_can_open_request(p_client uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_client and p.is_active)
     and not profile_on_cooldown(p_client)
     and client_active_request_count(p_client) < app_setting_int('max_active_requests_per_client', 2)
$$;

-- ===== 3. Descoberta never mostra perfis bloqueados ------------------------
create or replace function nearby_providers(p_request uuid, p_radius_m int, p_limit int default 10)
returns table (provider_id uuid, distance_m int, rating_avg numeric)
language sql stable security definer set search_path = public as $$
  select pr.provider_id,
         ST_Distance(pr.location, r.location)::int,
         pp.rating_avg
  from public.service_requests r
  join public.provider_presence pr
    on pr.is_online
   and pr.updated_at > now() - interval '90 seconds'
   and pr.active_job_id is null
   and r.category_id = any(pr.categories)
   and ST_DWithin(pr.location, r.location, p_radius_m)
  join public.provider_profiles pp
    on pp.profile_id = pr.provider_id
   and pp.is_published and pp.is_available and pp.verification = 'approved'
  join public.profiles p
    on p.id = pr.provider_id and p.is_active
  where r.id = p_request
    and provider_can_take_request(pr.provider_id, r.id)
    and not exists (select 1 from public.request_offers o
                    where o.request_id = r.id and o.provider_id = pr.provider_id)
  order by provider_priority_score(pr.provider_id, r.client_id) desc,
           ST_Distance(pr.location, r.location),
           pp.rating_avg desc
  limit p_limit;
$$;

create or replace function search_providers(
  p_q text default null, p_category int default null, p_district int default null,
  p_province smallint default null, p_min_rating numeric default 0,
  p_verified_only boolean default false, p_limit int default 20, p_offset int default 0
) returns table (
  profile_id uuid, slug text, business_name text, headline text, rating_avg numeric,
  rating_count int, verified boolean, is_featured boolean, is_priority boolean, rank real
) language sql stable security definer set search_path = public as $$
  select pp.profile_id, pp.slug, pp.business_name, pp.headline, pp.rating_avg, pp.rating_count,
         (pp.verification='approved') as verified,
         exists(select 1 from public.boosts b where b.provider_id=pp.profile_id and b.type='featured'
                and b.ends_at>now() and (b.category_id is null or b.category_id=p_category)) as is_featured,
         exists(select 1 from public.boosts b where b.provider_id=pp.profile_id and b.type='priority_search'
                and b.ends_at>now()) as is_priority,
         case when p_q is null or p_q='' then 0::real
              else ts_rank(pp.search_document, websearch_to_tsquery('portuguese', unaccent(p_q))) end as rank
  from public.provider_profiles pp
  join public.profiles p on p.id = pp.profile_id and p.is_active
  left join public.districts d on d.id = pp.district_id
  where pp.is_published
    and (p_category is null or exists(select 1 from public.provider_categories pc
                                     where pc.provider_id=pp.profile_id and pc.category_id=p_category))
    and (p_district is null or pp.district_id = p_district)
    and (p_province is null or d.province_id = p_province)
    and pp.rating_avg >= p_min_rating
    and (not p_verified_only or pp.verification='approved')
    and (p_q is null or p_q='' or pp.search_document @@ websearch_to_tsquery('portuguese', unaccent(p_q))
         or pp.business_name % p_q)
  order by provider_priority_score(pp.profile_id, null) desc,
           is_featured desc, is_priority desc, rank desc, pp.rating_avg desc, pp.jobs_completed desc
  limit p_limit offset p_offset;
$$;

-- ===== 4. Políticas RESTRICTIVE: inactivo não escreve ---------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'profiles', 'provider_profiles', 'provider_categories', 'provider_presence',
    'provider_services', 'provider_media', 'service_requests', 'request_offers',
    'request_media', 'job_price_proposals', 'jobs', 'job_addenda', 'job_charges',
    'job_payments', 'job_location_log', 'job_qr_tokens', 'job_refunds', 'quotes',
    'conversations', 'messages', 'notifications', 'reviews', 'favorites', 'referrals',
    'verification_documents', 'verification_events', 'verification_checks',
    'terms_acceptances', 'wallets', 'wallet_transactions', 'credit_transactions',
    'payments', 'payouts', 'provider_payout_accounts', 'provider_penalties',
    'subscriptions', 'boosts', 'push_subscriptions', 'reports', 'support_tickets',
    'ticket_messages', 'ticket_attachments', 'ticket_events', 'companies',
    'company_masters', 'company_documents', 'service_credits', 'approval_requests',
    'audit_logs', 'staff_profiles'
  ] loop
    execute format('drop policy if exists %I on public.%I',
                   'bloqueio_' || t || '_insert', t);
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated with check (public.current_profile_is_active())',
      'bloqueio_' || t || '_insert', t
    );

    execute format('drop policy if exists %I on public.%I',
                   'bloqueio_' || t || '_update', t);
    execute format(
      'create policy %I on public.%I as restrictive for update to authenticated using (public.current_profile_is_active()) with check (public.current_profile_is_active())',
      'bloqueio_' || t || '_update', t
    );

    execute format('drop policy if exists %I on public.%I',
                   'bloqueio_' || t || '_delete', t);
    execute format(
      'create policy %I on public.%I as restrictive for delete to authenticated using (public.current_profile_is_active())',
      'bloqueio_' || t || '_delete', t
    );
  end loop;
end $$;

-- ===== 5. Pedidos never apontam para contas bloqueadas --------------------
create or replace function trg_service_requests_parties_active()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.client_id is not null
     and not exists (select 1 from public.profiles p where p.id = new.client_id and p.is_active) then
    raise exception 'client_inactive';
  end if;

  if new.target_provider_id is not null
     and not exists (select 1 from public.profiles p where p.id = new.target_provider_id and p.is_active) then
    raise exception 'provider_inactive';
  end if;

  return new;
end $$;

drop trigger if exists service_requests_parties_active on public.service_requests;
create trigger service_requests_parties_active
  before insert or update of client_id, target_provider_id on public.service_requests
  for each row execute function public.trg_service_requests_parties_active();

-- ===== 6. Permissões ------------------------------------------------------
revoke all on function acting_user() from public, anon, authenticated;
revoke all on function current_profile_is_active() from public, anon;
revoke all on function trg_service_requests_parties_active() from public, anon, authenticated;
grant execute on function current_profile_is_active() to authenticated;
