-- 0275: avarias/preços por categoria, configuração central da deslocação e
-- cálculo obrigatório de serviço + deslocação.
-- O algoritmo de deslocação continua a ser o calculate_travel_fee (0259/0262);
-- aqui só partilhamos a mesma regra com estimativas antes do pedido existir.

create table if not exists public.service_faults (
  id uuid primary key default gen_random_uuid(),
  category_id integer not null references public.categories(id),
  slug text not null,
  label text not null,
  description text,
  price numeric(12,2) not null check (price >= 0),
  active boolean not null default true,
  sort_order smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category_id, slug)
);

alter table public.service_faults enable row level security;

drop policy if exists secure_public_service_faults on public.service_faults;
create policy secure_public_service_faults on public.service_faults
  for select to anon, authenticated using (active);

-- O Supabase dá privilégios por defeito a anon/authenticated em tabelas novas.
-- Revogamos tudo e deixamos apenas leitura (a RLS filtra por active).
revoke all on public.service_faults from anon, authenticated;
grant select on public.service_faults to anon, authenticated;

-- 1. Lista de avarias por categoria raiz. "Outro" também tem preço de
--    diagnóstico para o total nunca ficar sem valor de serviço.
insert into public.service_faults (category_id, slug, label, price, sort_order) values
  (1, 'nao-arranca', 'O carro não arranca / bateria', 250, 1),
  (1, 'travoes', 'Travões / pastilhas', 450, 2),
  (1, 'pneu-furado', 'Pneu furado / substituição', 200, 3),
  (1, 'oleo-filtros', 'Óleo e filtros', 350, 4),
  (1, 'luzes-electrica', 'Luzes / instalação eléctrica', 300, 5),
  (1, 'ar-condicionado', 'Ar condicionado', 500, 6),
  (1, 'outro', 'Outro / diagnóstico automóvel', 150, 99),

  (7, 'fuga-agua', 'Fuga de água / canalização', 350, 1),
  (7, 'torneira-sanita', 'Torneira ou sanita entupida', 250, 2),
  (7, 'fissura-reboco', 'Fissura / reboco', 400, 3),
  (7, 'porta-fechadura', 'Porta ou fechadura', 250, 4),
  (7, 'pintura-parede', 'Pintura de parede', 500, 5),
  (7, 'outro', 'Outro / diagnóstico de reparação', 150, 99),

  (17, 'explicacao-domicilio', 'Explicação ao domicílio', 60, 1),
  (17, 'explicacao-online', 'Explicação online', 45, 2),
  (17, 'preparacao-exame', 'Preparação para exame', 120, 3),
  (17, 'outro', 'Outro / diagnóstico de apoio escolar', 60, 99),

  (25, 'computador-nao-liga', 'Computador não liga', 250, 1),
  (25, 'instalacao-software', 'Instalação de software', 200, 2),
  (25, 'rede-wifi', 'Rede / Wi-Fi', 250, 3),
  (25, 'substituicao-ecra', 'Substituição de ecrã', 350, 4),
  (25, 'outro', 'Outro / diagnóstico técnico', 150, 99),

  (30, 'limpeza-residencial', 'Limpeza residencial', 400, 1),
  (30, 'limpeza-escritorio', 'Limpeza de escritório', 600, 2),
  (30, 'limpeza-pos-obra', 'Limpeza pós-obra', 800, 3),
  (30, 'poda-relva', 'Poda / relva', 300, 4),
  (30, 'mudanca', 'Mudança / transporte', 500, 5),
  (30, 'outro', 'Outro / diagnóstico de limpeza', 200, 99),

  (35, 'corte-cabelo', 'Corte de cabelo', 250, 1),
  (35, 'tratamento', 'Tratamento / hidratação', 450, 2),
  (35, 'unhas', 'Unhas / manicure', 250, 3),
  (35, 'massagem', 'Massagem', 500, 4),
  (35, 'outro', 'Outro / diagnóstico de beleza', 250, 99),

  (41, 'montagem', 'Montagem do evento', 1500, 1),
  (41, 'decoracao', 'Decoração', 1200, 2),
  (41, 'som-imagem', 'Som e imagem', 1000, 3),
  (41, 'outro', 'Outro / diagnóstico de evento', 800, 99),

  (47, 'frigorifico', 'Frigorífico', 400, 1),
  (47, 'maquina-lavar', 'Máquina de lavar', 350, 2),
  (47, 'ar-condicionado', 'Ar condicionado', 450, 3),
  (47, 'micro-ondas', 'Micro-ondas', 250, 4),
  (47, 'outro', 'Outro / diagnóstico de electrodoméstico', 200, 99),

  (51, 'costura-arranjo', 'Costura / arranjo', 200, 1),
  (51, 'ajuste-roupa', 'Ajuste de roupa', 150, 2),
  (51, 'fecho-ziper', 'Fecho / zíper', 100, 3),
  (51, 'outro', 'Outro / diagnóstico de moda', 150, 99)
on conflict (category_id, slug) do update
  set label = excluded.label,
      price = excluded.price,
      sort_order = excluded.sort_order,
      active = true,
      updated_at = now();

-- 2. O pedido passa a guardar a avaria escolhida e o valor de serviço usado
--    no total. Estes campos são do cliente: o prestador não pode reescrevê-los.
alter table public.service_requests
  add column if not exists fault_id uuid references public.service_faults(id) on delete set null;

alter table public.service_requests
  add column if not exists service_amount numeric(12,2) not null default 0;

create or replace function public.guard_service_requests_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  -- O cliente pode editar o próprio pedido.
  if auth.uid() = old.client_id then
    return new;
  end if;

  -- Prestador: só pode aceitar/avançar/liberar o pedido, não reescrever o conteúdo.
  if new.client_id is distinct from old.client_id
     or new.category_id is distinct from old.category_id
     or new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.district_id is distinct from old.district_id
     or new.address is distinct from old.address
     or new.location is distinct from old.location
     or new.budget_min is distinct from old.budget_min
     or new.budget_max is distinct from old.budget_max
     or new.mode is distinct from old.mode
     or new.urgency is distinct from old.urgency
     or new.symptom_id is distinct from old.symptom_id
     or new.fault_id is distinct from old.fault_id
     or new.service_amount is distinct from old.service_amount
     or new.search_radius_m is distinct from old.search_radius_m
     or new.safety_ack is distinct from old.safety_ack
  then
    raise exception 'service_request_fields_immutable';
  end if;

  if new.target_provider_id is not null and new.target_provider_id <> auth.uid() then
    raise exception 'invalid_target_provider';
  end if;

  return new;
end $$;

-- 3. Regra de deslocação partilhada. A administração altera pricing_rules;
--    todos os cálculos (estimativa, pedido, proposta) passam a ler daqui.
create or replace function public.travel_rule_for(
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
     and kind = 'travel'
     and effective_from <= now()
     and (effective_to is null or effective_to >= now())
     and (
       scope = 'global'
       or (scope = 'category' and category_id = p_category_id)
       or (scope = 'district' and district_id = p_district_id)
       or (scope = 'catalog' and catalog_id = p_catalog)
     )
   order by
     case
       when scope = 'catalog' and catalog_id = p_catalog then 4
       when scope = 'district' and district_id = p_district_id then 3
       when scope = 'category' and category_id = p_category_id then 2
       when scope = 'global' then 1
       else 0
     end desc,
     priority desc
   limit 1
$$;

create or replace function public.travel_amount_from_distance(
  p_distance_km numeric,
  p_rule public.pricing_rules
)
returns numeric
language plpgsql
immutable
set search_path = public
as $$
declare
  v_raw numeric;
begin
  v_raw := coalesce(p_rule.base_fee, 100)
         + coalesce(p_rule.per_km, 25) * greatest(0, coalesce(p_distance_km, 0) - coalesce(p_rule.included_km, 2));
  v_raw := greatest(coalesce(p_rule.min_fee, 150), least(coalesce(p_rule.max_fee, 600), v_raw));
  return round(v_raw / 5) * 5;
end $$;

-- 4. Manter calculate_travel_fee com o mesmo comportamento de antes, mas a
--    usar a regra partilhada (sem segundo algoritmo).
create or replace function public.calculate_travel_fee(p_request uuid, p_provider uuid default null)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req service_requests;
  v_provider uuid;
  v_provider_loc geography;
  v_catalog uuid;
  v_rule pricing_rules;
  v_distance_km numeric;
begin
  select * into v_req from service_requests where id = p_request;
  if not found then return 0; end if;

  v_provider := coalesce(p_provider, v_req.target_provider_id);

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

  select catalog_id into v_catalog
    from jobs
   where request_id = v_req.id
   order by created_at desc
   limit 1;

  v_rule := public.travel_rule_for(v_req.category_id, v_req.district_id, v_catalog);

  if v_req.location is not null and v_provider_loc is not null then
    v_distance_km := round(
      (ST_Distance(v_req.location, v_provider_loc) / 1000 * coalesce(v_rule.road_factor, 1.25))::numeric,
      2
    );
  else
    v_distance_km := 0;
  end if;

  return public.travel_amount_from_distance(v_distance_km, v_rule);
end $$;

-- 5. Estimativa antes do pedido existir: usa o mestre online mais próximo da
--    categoria ou, se não houver ninguém, a taxa mínima configurada.
create or replace function public.estimate_service_total(
  p_lat double precision,
  p_lng double precision,
  p_category_id integer,
  p_fault_id uuid default null,
  p_provider uuid default null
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
    v_rule := public.travel_rule_for(p_category_id, null, null);
    v_travel := public.travel_amount_from_distance(0, v_rule);
    v_service := 0;
    v_label := 'Serviço por definir';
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

    v_rule := public.travel_rule_for(p_category_id, null, null);

    if v_provider_loc is not null then
      v_distance_km := round(
        (ST_Distance(v_client, v_provider_loc) / 1000 * coalesce(v_rule.road_factor, 1.25))::numeric,
        2
      );
    else
      v_distance_km := 0;
    end if;

    v_travel := public.travel_amount_from_distance(v_distance_km, v_rule);

    select f.price, f.label into v_service, v_label
      from service_faults f
     where f.id = p_fault_id
       and f.active;

    if v_service is null then
      v_service := 0;
      v_label := 'Serviço por definir';
    end if;
  end if;

  return jsonb_build_object(
    'service_amount', coalesce(v_service, 0),
    'travel_amount', coalesce(v_travel, 0),
    'total_amount', coalesce(v_service, 0) + coalesce(v_travel, 0),
    'fault_label', coalesce(v_label, 'Serviço por definir'),
    'distance_km', coalesce(v_distance_km, 0),
    'provider_id', v_provider
  );
end $$;

-- 6. Total real do pedido: sempre serviço + deslocação.
create or replace function public.compute_service_total(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req service_requests;
  v_service numeric;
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

revoke all on function public.estimate_service_total(double precision, double precision, integer, uuid, uuid) from public, anon;
revoke all on function public.compute_service_total(uuid) from public, anon;
revoke all on function public.travel_rule_for(integer, integer, uuid) from public, anon;
revoke all on function public.travel_amount_from_distance(numeric, public.pricing_rules) from public, anon;

grant execute on function public.estimate_service_total(double precision, double precision, integer, uuid, uuid) to authenticated;
grant execute on function public.compute_service_total(uuid) to authenticated;
grant execute on function public.travel_rule_for(integer, integer, uuid) to authenticated;
grant execute on function public.travel_amount_from_distance(numeric, public.pricing_rules) to authenticated;
