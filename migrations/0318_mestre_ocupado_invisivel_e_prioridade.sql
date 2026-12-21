-- 0318: mestre ocupado não fica visível até terminar o serviço + prioridade
--
-- 1. provider_active_job_statuses passa a incluir 'disputed' (serviço ainda
--    não terminado). Usado por sync_provider_active_job, trg_one_active_job,
--    provider_has_active_job e pelos novos filtros de visibilidade.
-- 2. nearby_providers e search_providers escondem quem tem um serviço activo
--    (não dependem só do campo provider_presence.active_job_id).
-- 3. available_providers_count(p_category) para a app cliente mostrar apenas
--    mestres online, elegíveis e LIVRES (sem serviço activo).
-- 4. provider_priority_score deixa de anular a prioridade quando o saldo de
--    operação é 0 (a comissão passou a ser retida no payout em 0313).

create or replace function public.provider_active_job_statuses()
returns job_status[]
language sql
immutable
as $$
  select array[
    'accepted','price_proposed','puxado','price_agreed','en_route',
    'arrived','in_service','in_progress','awaiting_confirmation','disputed'
  ]::job_status[]
$$;

create or replace function public.provider_priority_score(p_provider uuid, p_client uuid DEFAULT NULL::uuid)
returns numeric
language plpgsql
stable
security definer
set search_path TO 'public'
as $$
declare
  v_plan plans;
  v_local timestamp;
  v_dow int;
  v_time time;
  v_mode text;
  v_start time;
  v_end time;
  v_score numeric := 0;
begin
  select pl.* into v_plan
    from subscriptions s
    join plans pl on pl.id = s.plan_id
   where s.provider_id = p_provider
     and s.status = 'active'
     and s.ends_at > now()
   order by s.ends_at desc
   limit 1;

  if not found then return 0; end if;

  v_local := timezone('Africa/Maputo', now());
  v_dow := extract(isodow from v_local)::int;
  v_time := v_local::time;
  v_mode := coalesce(v_plan.priority_hours->>'mode', 'none');
  v_start := coalesce((v_plan.priority_hours->>'start')::time, '00:00'::time);
  v_end := coalesce((v_plan.priority_hours->>'end')::time, '23:59'::time);

  if v_mode = 'always' then
    v_score := 1000;
  elsif v_mode = 'weekend' and v_dow >= 6 and v_time between v_start and v_end then
    v_score := 1000;
  elsif v_mode = 'weekdays' and v_dow <= 5 and v_time between v_start and v_end then
    v_score := 1000;
  end if;

  if coalesce(v_plan.weekend_priority, false) and v_dow >= 6 then
    v_score := greatest(v_score, 1000);
  end if;

  if p_client is not null and coalesce(v_plan.recurring_visibility, false) then
    if exists (
      select 1 from jobs j
       where j.provider_id = p_provider
         and j.client_id = p_client
         and j.status = 'completed'
    ) then
      v_score := v_score + 250;
    end if;
  end if;

  v_score := v_score + coalesce(v_plan.rating_boost, 0) * 100;
  return v_score;
end $$;

create or replace function public.nearby_providers(p_request uuid, p_radius_m integer, p_limit integer default 10)
returns table(provider_id uuid, distance_m integer, rating_avg numeric)
language sql
stable
security definer
set search_path TO 'public'
as $$
  select pr.provider_id,
         coalesce(ST_Distance(pr.location, r.location)::int, 0),
         pp.rating_avg
  from public.service_requests r
  join public.provider_presence pr
    on pr.is_online
   and pr.active_job_id is null
   and r.category_id = any(pr.categories)
   and (
     r.fulfillment_mode = 'remote'
     or (
       pr.location is not null
       and r.location is not null
       and ST_DWithin(pr.location, r.location, p_radius_m)
     )
   )
  join public.provider_profiles pp
    on pp.profile_id = pr.provider_id
   and public.provider_pilot_can_work(pp.profile_id)
  where r.id = p_request
    and not exists (
      select 1
        from public.jobs j
        join public.service_requests sr on sr.id = j.request_id
       where j.provider_id = pr.provider_id
         and j.status = any(public.provider_active_job_statuses())
         and coalesce(sr.status::text, '') not in ('cancelled','completed')
    )
    and provider_can_take_request(pr.provider_id, r.id)
    and not exists (select 1 from public.request_offers o
                    where o.request_id = r.id and o.provider_id = pr.provider_id)
  order by provider_priority_score(pr.provider_id, r.client_id) desc,
           coalesce(ST_Distance(pr.location, r.location), 0),
           pp.rating_avg desc
  limit p_limit;
$$;

create or replace function public.available_providers_count(p_category integer default null)
returns integer
language sql
stable
security definer
set search_path TO 'public'
as $$
  select count(*)::int
  from public.provider_presence pr
  join public.provider_profiles pp on pp.profile_id = pr.provider_id
  where pr.is_online
    and pr.active_job_id is null
    and (p_category is null or p_category = any(pr.categories))
    and public.provider_pilot_can_work(pr.provider_id)
    and public.provider_can_take_request(pr.provider_id, null)
    and not exists (
      select 1
        from public.jobs j
        join public.service_requests sr on sr.id = j.request_id
       where j.provider_id = pr.provider_id
         and j.status = any(public.provider_active_job_statuses())
         and coalesce(sr.status::text, '') not in ('cancelled','completed')
    );
$$;

revoke all on function public.available_providers_count(integer) from public, anon;
grant execute on function public.available_providers_count(integer) to authenticated;

create or replace function public.search_providers(
  p_q text DEFAULT NULL::text,
  p_category integer DEFAULT NULL::integer,
  p_district integer DEFAULT NULL::integer,
  p_province smallint DEFAULT NULL::smallint,
  p_min_rating numeric DEFAULT 0,
  p_verified_only boolean DEFAULT false,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
returns table(profile_id uuid, slug text, business_name text, headline text, rating_avg numeric, rating_count integer, verified boolean, is_featured boolean, is_priority boolean, rank real)
language sql
stable
security definer
set search_path TO 'public'
as $$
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
    and not exists (
      select 1
        from public.jobs j
        join public.service_requests sr on sr.id = j.request_id
       where j.provider_id = pp.profile_id
         and j.status = any(public.provider_active_job_statuses())
         and coalesce(sr.status::text, '') not in ('cancelled','completed')
    )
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
$$;
