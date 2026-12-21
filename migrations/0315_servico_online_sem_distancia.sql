-- 0315: serviços online (remote) não dependem de localização/distância
--
-- Antes, nearby_providers exigia pr.location is not null mesmo para pedidos
-- remote, pelo que mestres online sem localização (ou sem GPS) não recebiam
-- ofertas de serviços online.
-- Agora: para remote basta is_online, categoria compatível, perfil elegível e
-- provider_can_take_request; a localização só é exigida para on_site.

create or replace function public.nearby_providers(p_request uuid, p_radius_m integer, p_limit integer default 10)
returns table(provider_id uuid, distance_m integer, rating_avg numeric)
language sql
stable
security definer
set search_path to 'public'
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
    and provider_can_take_request(pr.provider_id, r.id)
    and not exists (select 1 from public.request_offers o
                    where o.request_id = r.id and o.provider_id = pr.provider_id)
  order by provider_priority_score(pr.provider_id, r.client_id) desc,
           coalesce(ST_Distance(pr.location, r.location), 0),
           pp.rating_avg desc
  limit p_limit;
$$;
