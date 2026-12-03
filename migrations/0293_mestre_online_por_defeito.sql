-- 0293: todo mestre fica ONLINE por defeito.
-- Antes, a procura só considerava mestres com heartbeat nos últimos 90 s
-- (app aberta). Agora o mestre conta como disponível enquanto
-- provider_presence.is_online = true, e só passa a offline quando desliga
-- explicitamente o botão na app. A localização usada é a última conhecida.

-- 1. Procura de mestres: sem exigência de heartbeat recente -----------------
create or replace function public.nearby_providers(p_request uuid, p_radius_m integer, p_limit integer default 10)
returns table(provider_id uuid, distance_m integer, rating_avg numeric)
language sql
stable security definer
set search_path = public
as $$
  select pr.provider_id,
         ST_Distance(pr.location, r.location)::int,
         pp.rating_avg
  from public.service_requests r
  join public.provider_presence pr
    on pr.is_online
   and pr.location is not null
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
$$;

-- 2. Notificação de novo pedido: mesma regra ------------------------------
create or replace function public.notify_new_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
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
     and public.provider_pilot_can_work(pr.provider_id)
     and new.category_id = any(pr.categories);

  return new;
end $$;

-- 3. Libertar dispositivo sem obrigar a ficar offline (ex.: terminar sessão) --
drop function if exists public.provider_release_device(uuid, text);

create or replace function public.provider_release_device(
  p_provider uuid,
  p_device_id text,
  p_go_offline boolean default true
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is not null and v_uid <> p_provider then
    raise exception 'forbidden';
  end if;

  perform pg_advisory_xact_lock(hashtext('provider_device:' || p_provider::text)::bigint);

  -- Desligar é uma escolha explícita do mestre: vale em qualquer dispositivo.
  if coalesce(p_go_offline, true) then
    update provider_presence
       set is_online = false,
           device_id = case when device_id = p_device_id then null else device_id end,
           updated_at = now()
     where provider_id = p_provider;
    return found;
  end if;

  update provider_presence
     set device_id = null
   where provider_id = p_provider
     and device_id = p_device_id;

  return found;
end $$;

revoke all on function public.provider_release_device(uuid, text, boolean) from public, anon;
grant execute on function public.provider_release_device(uuid, text, boolean) to authenticated, service_role;

-- 4. Novo mestre nasce online ---------------------------------------------
create or replace function public.trg_provider_presence_default_online()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into provider_presence(provider_id, is_online, categories, updated_at)
  values (
    new.profile_id,
    true,
    case when new.primary_category_id is not null then array[new.primary_category_id] else '{}'::int[] end,
    now()
  )
  on conflict (provider_id) do nothing;
  return new;
end $$;

drop trigger if exists trg_provider_presence_default_online on public.provider_profiles;
create trigger trg_provider_presence_default_online
  after insert on public.provider_profiles
  for each row execute function public.trg_provider_presence_default_online();

-- 5. Mestres existentes: criar presença em falta e pôr online ---------------
insert into provider_presence(provider_id, is_online, categories, updated_at)
select pp.profile_id,
       true,
       array_remove(array(
         select distinct x from unnest(
           array[pp.primary_category_id]
           || coalesce((select array_agg(pc.category_id) from provider_categories pc
                         where pc.provider_id = pp.profile_id), '{}'::int[])
         ) as x
       ), null),
       now()
  from provider_profiles pp
  join profiles p on p.id = pp.profile_id and p.is_active
 where not exists (select 1 from provider_presence z where z.provider_id = pp.profile_id)
on conflict (provider_id) do nothing;

update provider_presence z
   set is_online = true
  from profiles p
 where p.id = z.provider_id
   and p.is_active
   and p.role = 'provider'
   and not z.is_online;
