-- 0287: durante o piloto, documentos/KYC nunca bloqueiam o mestre
--  * verificação pendente/rejeitada não retira publicação, disponibilidade nem pedidos;
--  * submeter documentos não baixa o estado do mestre;
--  * o bloqueio administrativo continua a valer via profiles.is_active / auth.banned_until.

-- ===== 1. Helpers de acesso ao piloto ---------------------------------------
create or replace function public.provider_is_pilot_verified(p_provider uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.provider_profiles pp
     where pp.profile_id = p_provider
       and (
         pp.verification = 'approved'
         or (
           now() < timestamptz '2026-12-31 23:59:59+03:00'
           and pp.temporary_access_until is not null
           and pp.temporary_access_until > now()
         )
       )
  );
$$;

create or replace function public.provider_pilot_can_work(p_provider uuid)
returns boolean
language sql
stable security definer
set search_path = public
as $$
  select public.provider_is_pilot_verified(p_provider)
     and exists (
       select 1
         from public.provider_profiles pp
         join public.profiles p on p.id = pp.profile_id and p.is_active
        where pp.profile_id = p_provider
          and pp.is_published
          and pp.is_available
     );
$$;

revoke all on function public.provider_is_pilot_verified(uuid) from public, anon, authenticated;
revoke all on function public.provider_pilot_can_work(uuid) from public, anon, authenticated;

-- ===== 2. Trigger: documentos nunca retiram o acesso durante o piloto --------
create or replace function public.trg_provider_pilot_access()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if now() < timestamptz '2026-12-31 23:59:59+03:00'
     and new.is_published
     and coalesce(new.verification::text, 'none') in ('none', 'pending', 'rejected')
     and (new.temporary_access_until is null or new.temporary_access_until > now())
  then
    new.verification := 'approved';
    new.verified_at := coalesce(new.verified_at, now());
    new.temporary_access_until := timestamptz '2026-12-31 23:59:59+03:00';
    new.temporary_access_granted_by := null;
    new.temporary_access_reason := 'documentos_ignorados_piloto_ate_31_12_2026';
    new.is_published := true;
    new.is_available := true;
  end if;
  return new;
end $$;

revoke all on function public.trg_provider_pilot_access() from public, anon, authenticated;

drop trigger if exists provider_pilot_access on public.provider_profiles;
create trigger provider_pilot_access
  before insert or update on public.provider_profiles
  for each row execute function public.trg_provider_pilot_access();

-- ===== 3. Backfill de mestres já bloqueados por documentos ------------------
update public.provider_profiles pp
   set verification = 'approved',
       verified_at = coalesce(pp.verified_at, now()),
       temporary_access_until = timestamptz '2026-12-31 23:59:59+03:00',
       temporary_access_granted_by = null,
       temporary_access_reason = 'documentos_ignorados_piloto_ate_31_12_2026',
       is_published = true,
       is_available = true,
       updated_at = now()
  from public.profiles p
 where p.id = pp.profile_id
   and p.is_active
   and now() < timestamptz '2026-12-31 23:59:59+03:00'
   and coalesce(pp.verification::text, 'none') <> 'approved';

-- ===== 4. Distribuição de pedidos usa o acesso ao piloto --------------------
create or replace function public.nearby_providers(
  p_request uuid,
  p_radius_m integer,
  p_limit integer default 10
)
returns table(provider_id uuid, distance_m integer, rating_avg numeric)
language sql
stable security definer
set search_path = public
as $function$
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
   and public.provider_pilot_can_work(pp.profile_id)
  where r.id = p_request
    and provider_can_take_request(pr.provider_id, r.id)
    and not exists (select 1 from public.request_offers o
                    where o.request_id = r.id and o.provider_id = pr.provider_id)
  order by provider_priority_score(pr.provider_id, r.client_id) desc,
           ST_Distance(pr.location, r.location),
           pp.rating_avg desc
  limit p_limit;
$function$;

create or replace function public.notify_new_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $function$
begin
  if new.status <> 'open' then
    return new;
  end if;

  if new.target_provider_id is not null then
    perform notify_user(
      new.target_provider_id,
      'new_request',
      'Novo pedido de serviço',
      coalesce(nullif(new.title, ''), 'Tens um novo pedido na tua área.'),
      jsonb_build_object('requestId', new.id, 'jobId', new.id, 'url', '/')
    );
    return new;
  end if;

  insert into notifications (profile_id, type, title, body, data)
  select distinct
         pr.provider_id,
         'new_request',
         'Novo pedido de serviço',
         coalesce(nullif(new.title, ''), 'Tens um novo pedido na tua categoria.'),
         jsonb_build_object('requestId', new.id, 'jobId', new.id, 'url', '/')
    from provider_presence pr
    join provider_profiles pp on pp.profile_id = pr.provider_id
   where pr.is_online
     and pr.updated_at > now() - interval '90 seconds'
     and public.provider_pilot_can_work(pr.provider_id)
     and new.category_id = any(pr.categories);

  return new;
end $function$;

-- ===== 5. Pesquisa não mostra mestres como "não verificados" ----------------
create or replace function public.search_providers(
  p_q text default null,
  p_category integer default null,
  p_district integer default null,
  p_province smallint default null,
  p_min_rating numeric default 0,
  p_verified_only boolean default false,
  p_limit integer default 20,
  p_offset integer default 0
)
returns table(
  profile_id uuid,
  slug text,
  business_name text,
  headline text,
  rating_avg numeric,
  rating_count integer,
  verified boolean,
  is_featured boolean,
  is_priority boolean,
  rank real
)
language sql
stable security definer
set search_path = public
as $function$
  select pp.profile_id, pp.slug, pp.business_name, pp.headline, pp.rating_avg, pp.rating_count,
         public.provider_is_pilot_verified(pp.profile_id) as verified,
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
    and (not p_verified_only or public.provider_is_pilot_verified(pp.profile_id))
    and (p_q is null or p_q='' or pp.search_document @@ websearch_to_tsquery('portuguese', unaccent(p_q))
         or pp.business_name % p_q)
  order by provider_priority_score(pp.profile_id, null) desc,
           is_featured desc, is_priority desc, rank desc, pp.rating_avg desc, pp.jobs_completed desc
  limit p_limit offset p_offset;
$function$;

insert into public._migrations (id, filename)
values (46, '0287_documentos_nao_bloqueiam_piloto.sql')
on conflict (filename) do nothing;
