-- 0292: presença do mestre passa a gravar a localização.
-- A app Pro v2 só enviava dispositivo e categorias para provider_claim_device,
-- por isso provider_presence.location ficava sempre null e nearby_providers
-- (ST_DWithin) nunca encontrava mestres reais: os pedidos ficavam sem ofertas.
-- Os novos parâmetros são opcionais; chamadas antigas continuam a funcionar e
-- mantêm a última localização conhecida.

drop function if exists public.provider_claim_device(uuid, text, integer[]);

create or replace function public.provider_claim_device(
  p_provider uuid,
  p_device_id text,
  p_categories integer[] default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy_m integer default null
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_presence provider_presence;
  v_uid uuid := auth.uid();
  v_location geography := null;
begin
  if v_uid is not null and v_uid <> p_provider then
    raise exception 'forbidden';
  end if;

  if p_provider is null or p_device_id is null or length(btrim(p_device_id)) = 0 then
    raise exception 'invalid_device';
  end if;

  if p_lat is not null and p_lng is not null
     and p_lat between -90 and 90 and p_lng between -180 and 180
     and not (p_lat = 0 and p_lng = 0) then
    v_location := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;
  end if;

  -- Serializa claims concorrentes (incluindo quando ainda não existe linha).
  perform pg_advisory_xact_lock(hashtext('provider_device:' || p_provider::text)::bigint);

  select * into v_presence
    from provider_presence
   where provider_id = p_provider
   for update;

  if found then
    if v_presence.device_id is not null
       and v_presence.device_id <> p_device_id
       and v_presence.updated_at > now() - interval '2 minutes' then
      return false;
    end if;

    update provider_presence
       set device_id = p_device_id,
           is_online = true,
           categories = coalesce(p_categories, categories),
           location = coalesce(v_location, location),
           accuracy_m = case when v_location is not null then p_accuracy_m else accuracy_m end,
           updated_at = now()
     where provider_id = p_provider;
  else
    insert into provider_presence(provider_id, is_online, categories, device_id, location, accuracy_m, updated_at)
    values (p_provider, true, coalesce(p_categories, '{}'::int[]), p_device_id, v_location, p_accuracy_m, now());
  end if;

  return true;
end $$;

revoke all on function public.provider_claim_device(uuid, text, integer[], double precision, double precision, integer) from public, anon;
grant execute on function public.provider_claim_device(uuid, text, integer[], double precision, double precision, integer) to authenticated, service_role;
