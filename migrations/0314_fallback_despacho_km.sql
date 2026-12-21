-- 0314: despacho para pedidos sem mestre num raio de 40 km
--
-- Antes: 20 km e, no máximo, 40 km. Se não houvesse mestre nesse raio o
-- pedido ficava sem ofertas até expirar (2 h).
-- Agora: escalões progressivos 20 -> 40 -> 100 -> 300 -> 1000 km; pára no
-- primeiro escalão que consegue enviar ofertas (continua a ordenar por
-- prioridade/distância e a limitar a 8 ofertas por ronda).

create or replace function public.dispatch_offers_tiered(p_request uuid, p_limit integer default 8)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_radii integer[] := array[20000, 40000, 100000, 300000, 1000000];
  v_radius integer;
  v_n integer;
begin
  foreach v_radius in array v_radii loop
    v_n := dispatch_offers_for_request(p_request, v_radius, p_limit, 60);
    if v_n > 0 then
      return v_n;
    end if;
  end loop;
  return 0;
end $$;

revoke all on function public.dispatch_offers_tiered(uuid, integer) from public, anon, authenticated;

create or replace function public.trg_dispatch_offers_on_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'open' then
    perform dispatch_offers_tiered(new.id, 8);
  end if;
  return new;
end $$;

create or replace function public.dispatch_open_request_offers()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_r record;
  v_total int := 0;
  v_n int;
  v_active int;
begin
  perform expire_stale_offers();

  for v_r in
    select r.id
      from service_requests r
     where r.status = 'open'
       and r.created_at > now() - interval '2 hours'
     order by r.created_at
     limit 40
  loop
    select count(*)::int into v_active
      from request_offers o
     where o.request_id = v_r.id
       and o.status in ('sent', 'viewed')
       and o.expires_at > now();

    if v_active >= 3 then
      continue;
    end if;

    v_n := dispatch_offers_tiered(v_r.id, 8);
    v_total := v_total + v_n;
  end loop;

  return v_total;
end $$;

revoke execute on function dispatch_open_request_offers() from public, anon, authenticated;
