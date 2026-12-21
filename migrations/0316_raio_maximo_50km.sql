-- 0316: limite máximo do raio de despacho passa a ser 50 km.
-- Escalões: 20 km -> 40 km -> 50 km (para no primeiro com ofertas).
-- Serviços remote continuam sem distância (migration 0315).

create or replace function public.dispatch_offers_tiered(p_request uuid, p_limit integer default 8)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_radii integer[] := array[20000, 40000, 50000];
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
