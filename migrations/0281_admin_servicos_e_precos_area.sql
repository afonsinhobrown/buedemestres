-- 0281: gestão administrativa do catálogo e dos preços por área
--  * o catálogo deixa de entrar "por magia": serviços, avarias e regras de
--    preço passam a ser criados/alterados no painel admin;
--  * pricing_rules aceita kind='service' e guarda o preço fixo em fixed_amount;
--  * uma regra de serviço pode ser global, por categoria, por distrito (área),
--    por serviço ou por área+serviço/categoria;
--  * estimativa e total do pedido passam a ler essa mesma regra, sem segundo
--    algoritmo de preços.

-- ===== 1. Regras de preço de serviço ---------------------------------------
alter table public.pricing_rules
  add column if not exists fixed_amount numeric(12,2);

alter table public.pricing_rules
  drop constraint if exists pricing_rules_kind_check;
alter table public.pricing_rules
  add constraint pricing_rules_kind_check
  check (kind in ('travel', 'night', 'weekend', 'urgency', 'hourly_rate', 'service'));

alter table public.pricing_rules
  drop constraint if exists pricing_rules_service_amount_check;
alter table public.pricing_rules
  add constraint pricing_rules_service_amount_check
  check (kind <> 'service' or (fixed_amount is not null and fixed_amount >= 0));

-- Evita duas regras idênticas para o mesmo serviço/área/categoria.
create unique index if not exists pricing_rules_service_scope_key
  on public.pricing_rules (
    kind,
    scope,
    coalesce(category_id, -1),
    coalesce(district_id, -1),
    coalesce(catalog_id, '00000000-0000-0000-0000-000000000000'::uuid),
    effective_from
  )
  where kind = 'service';

-- Regra aplicável: área+serviço > área+categoria > área > serviço >
-- categoria > global. Isso mantém um preço fixo por distrito sem obrigar o
-- cliente a escrever o valor à mão.
create or replace function public.service_price_rule_for(
  p_category_id integer,
  p_district_id integer,
  p_catalog uuid
)
returns public.pricing_rules
language sql
stable
set search_path = public
as $$
  select *
    from pricing_rules
   where active
     and kind = 'service'
     and effective_from <= now()
     and (effective_to is null or effective_to >= now())
     and (
       (
         scope = 'global'
         and category_id is null
         and district_id is null
         and catalog_id is null
       )
       or (
         scope = 'category'
         and category_id = p_category_id
         and district_id is null
         and catalog_id is null
       )
       or (
         scope = 'district'
         and (district_id is null or district_id = p_district_id)
         and (category_id is null or category_id = p_category_id)
         and (catalog_id is null or catalog_id = p_catalog)
       )
       or (
         scope = 'catalog'
         and catalog_id = p_catalog
         and district_id is null
       )
     )
   order by
     case
       when scope = 'district'
            and district_id = p_district_id
            and catalog_id = p_catalog then 5
       when scope = 'district'
            and district_id = p_district_id
            and category_id = p_category_id then 4
       when scope = 'district' and district_id = p_district_id then 3
       when scope = 'catalog' and catalog_id = p_catalog then 2
       when scope = 'category' and category_id = p_category_id then 1
       when scope = 'global' then 0
       else -1
     end desc,
     priority desc,
     effective_from desc
   limit 1
$$;

-- Preço de serviço autoritativo: regra do admin > avaria do catálogo >
-- serviço do catálogo > valor que já vinha no pedido (orçamento negociado).
create or replace function public.service_amount_for(
  p_category_id integer,
  p_district_id integer,
  p_catalog uuid,
  p_fault_id uuid,
  p_fallback numeric default null
)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rule pricing_rules;
  v_price numeric;
begin
  v_rule := public.service_price_rule_for(p_category_id, p_district_id, p_catalog);
  if v_rule.id is not null and v_rule.fixed_amount is not null then
    return round(v_rule.fixed_amount, 2);
  end if;

  if p_fault_id is not null then
    select f.price
      into v_price
      from service_faults f
     where f.id = p_fault_id
       and f.active
       and (
         p_category_id is null
         or f.category_id = p_category_id
         or f.category_id = coalesce(
              (select parent_id from categories where id = p_category_id), -1
            )
       );
  end if;

  if v_price is null and p_catalog is not null then
    select coalesce(s.fixed_labor_amount, s.min_labor, 0)
      into v_price
      from service_catalog s
     where s.id = p_catalog
       and s.active;
  end if;

  if v_price is null or v_price <= 0 then
    v_price := p_fallback;
  end if;

  return round(coalesce(v_price, 0), 2);
end $$;

-- Taxa de diagnóstico/deslocação configurada no painel (sem número fixo no
-- código das apps).
create or replace function public.diagnostic_fee_for_request(p_request uuid)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_req service_requests;
  v_rule pricing_rules;
begin
  select * into v_req from service_requests where id = p_request;

  if found then
    v_rule := public.travel_rule_for(v_req.category_id, v_req.district_id, null);
  else
    v_rule := public.travel_rule_for(null, null, null);
  end if;

  return public.travel_amount_from_distance(0, v_rule);
end $$;

revoke all on function public.service_amount_for(integer, integer, uuid, uuid, numeric) from public, anon, authenticated;
revoke all on function public.diagnostic_fee_for_request(uuid) from public, anon, authenticated;
grant execute on function public.service_amount_for(integer, integer, uuid, uuid, numeric) to authenticated;
grant execute on function public.diagnostic_fee_for_request(uuid) to authenticated;

-- ===== 2. Estimativa antes do pedido ---------------------------------------
-- A assinatura muda: removemos a antiga para não ficarem duas sobrecargas no
-- PostgREST ( chamadas por nome ficariam ambíguas ).
drop function if exists public.estimate_service_total(double precision, double precision, integer, uuid, uuid);

create or replace function public.estimate_service_total(
  p_lat double precision,
  p_lng double precision,
  p_category_id integer,
  p_fault_id uuid default null,
  p_provider uuid default null,
  p_district_id integer default null,
  p_catalog uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_client geography;
  v_provider uuid;
  v_provider_loc geography;
  v_rule pricing_rules;
  v_distance_km numeric;
  v_service numeric;
  v_travel numeric;
  v_label text;
begin
  v_provider := p_provider;

  if p_lat is null or p_lng is null then
    v_rule := public.travel_rule_for(p_category_id, p_district_id, p_catalog);
    v_travel := public.travel_amount_from_distance(0, v_rule);
  else
    v_client := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;

    if v_provider is null then
      select pp.provider_id
        into v_provider
        from provider_presence pp
       where pp.is_online
         and pp.location is not null
         and p_category_id = any(pp.categories)
       order by pp.location <-> v_client
       limit 1;
    end if;

    if v_provider is not null then
      select location into v_provider_loc
        from provider_presence
       where provider_id = v_provider
         and location is not null
       order by updated_at desc
       limit 1;

      if v_provider_loc is null then
        select ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography
          into v_provider_loc
          from provider_profiles
         where profile_id = v_provider
           and lat is not null
           and lng is not null;
      end if;
    end if;

    v_rule := public.travel_rule_for(p_category_id, p_district_id, p_catalog);

    if v_provider_loc is not null then
      v_distance_km := round(
        (ST_Distance(v_client, v_provider_loc) / 1000 * coalesce(v_rule.road_factor, 1.25))::numeric,
        2
      );
    else
      v_distance_km := 0;
    end if;

    v_travel := public.travel_amount_from_distance(v_distance_km, v_rule);
  end if;

  v_service := public.service_amount_for(p_category_id, p_district_id, p_catalog, p_fault_id, 0);

  if p_fault_id is not null then
    select f.label into v_label
      from service_faults f
     where f.id = p_fault_id
       and f.active;
  end if;

  if v_label is null and p_catalog is not null then
    select s.name into v_label
      from service_catalog s
     where s.id = p_catalog
       and s.active;
  end if;

  v_label := coalesce(v_label, 'Serviço por definir');

  return jsonb_build_object(
    'service_amount', coalesce(v_service, 0),
    'travel_amount', coalesce(v_travel, 0),
    'total_amount', coalesce(v_service, 0) + coalesce(v_travel, 0),
    'fault_label', v_label,
    'distance_km', coalesce(v_distance_km, 0),
    'provider_id', v_provider,
    'district_id', p_district_id,
    'catalog_id', p_catalog
  );
end $$;

revoke all on function public.estimate_service_total(double precision, double precision, integer, uuid, uuid, integer, uuid) from public, anon, authenticated;
grant execute on function public.estimate_service_total(double precision, double precision, integer, uuid, uuid, integer, uuid) to authenticated;

-- ===== 3. Total do pedido --------------------------------------------------
-- Regra do admin ganha ao valor escrito no pedido. Um valor negociado acima
-- do catálogo só prevalece quando não existe regra fixa e já existe acordo.
create or replace function public.compute_service_total(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req service_requests;
  v_rule pricing_rules;
  v_service numeric;
  v_admin_service numeric;
  v_agreed numeric;
  v_travel numeric;
  v_label text;
begin
  select * into v_req from service_requests where id = p_request;
  if not found then
    return jsonb_build_object(
      'service_amount', 0, 'travel_amount', 0, 'total_amount', 0,
      'fault_label', 'Pedido não encontrado', 'request_id', p_request
    );
  end if;

  v_service := coalesce(v_req.service_amount, 0);
  v_rule := public.service_price_rule_for(v_req.category_id, v_req.district_id, null);

  if v_rule.id is not null and v_rule.fixed_amount is not null then
    v_service := round(v_rule.fixed_amount, 2);
  else
    v_admin_service := public.service_amount_for(
      v_req.category_id, v_req.district_id, null, v_req.fault_id, null
    );

    select coalesce(agreed_amount, 0) into v_agreed
      from jobs
     where request_id = v_req.id
     order by created_at desc
     limit 1;

    if coalesce(v_admin_service, 0) > 0 and coalesce(v_agreed, 0) <= 0 then
      v_service := v_admin_service;
    end if;
  end if;

  v_travel := coalesce(public.calculate_travel_fee(p_request), 0);

  select f.label into v_label
    from service_faults f
   where f.id = v_req.fault_id;

  if v_label is null then
    v_label := case when v_service > 0 then 'Serviço predefinido' else 'Serviço por definir' end;
  end if;

  return jsonb_build_object(
    'service_amount', v_service,
    'travel_amount', v_travel,
    'total_amount', v_service + v_travel,
    'fault_label', v_label,
    'request_id', p_request
  );
end $$;
