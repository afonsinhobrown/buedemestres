-- 0299: preço autoritativo no servidor e fluxo por modo de execução
--
-- Corrige:
--  1. O valor proposto pelo mestre nunca era cobrado: compute_service_total
--     ignorava job_price_proposals (orçamentos cobravam só a deslocação).
--  2. O cliente escrevia service_amount ao criar/editar o pedido e podia pôr
--     qualquer valor. Passa a ser calculado aqui a partir do catálogo/avaria.
--  3. O serviço escolhido no catálogo não ficava gravado (catalog_id).
--  4. Serviços por hora cobravam sempre 1 hora (coluna hours).
--  5. Serviços online / levar ao mestre / estafeta cobravam deslocação e
--     exigiam mestre a 20 km (fulfillment_mode).
--  6. Sobretaxa de urgência aplicada mesmo quando o cliente não a escolheu
--     (urgency_chosen).
--  7. "Pagar só deslocação/diagnóstico" passa a ser um pagamento real
--     (diagnostic_only, só o servidor o activa).
--  8. Cliente deixa de poder alterar valores de propostas e de jobs.

-- ── Colunas ──────────────────────────────────────────────────────────────
alter table public.service_requests
  add column if not exists catalog_id uuid references public.service_catalog(id),
  add column if not exists hours numeric(4,1),
  add column if not exists fulfillment_mode text not null default 'on_site',
  add column if not exists urgency_chosen boolean not null default true,
  add column if not exists diagnostic_only boolean not null default false;

alter table public.service_requests drop constraint if exists service_requests_fulfillment_mode_check;
alter table public.service_requests
  add constraint service_requests_fulfillment_mode_check
  check (fulfillment_mode in ('on_site', 'remote', 'pickup', 'delivery'));

alter table public.service_requests drop constraint if exists service_requests_hours_check;
alter table public.service_requests
  add constraint service_requests_hours_check check (hours is null or (hours >= 1 and hours <= 12));

create index if not exists service_requests_catalog_idx on public.service_requests(catalog_id);

-- ── Leitura do catálogo (inclui itens que o cliente não vê por RLS) ─────
create or replace function public.catalog_item_for_pricing(p_catalog uuid)
returns public.service_catalog
language sql
stable
security definer
set search_path = public
as $$
  select * from public.service_catalog where id = p_catalog and active
$$;
revoke all on function public.catalog_item_for_pricing(uuid) from public, anon;
-- O trigger corre como o cliente; só devolve itens activos (já públicos).
grant execute on function public.catalog_item_for_pricing(uuid) to authenticated, service_role;

-- ── Trigger: campos de preço calculados no servidor ─────────────────────
create or replace function public.trg_service_requests_pricing()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_cat public.service_catalog;
  v_client boolean := current_user in ('authenticated', 'anon');
begin
  if v_client then
    if tg_op = 'INSERT' then
      new.diagnostic_only := false;
    else
      -- diagnostic_only só é activado pelo servidor (/api/payments/charge).
      if new.diagnostic_only is distinct from old.diagnostic_only then
        raise exception 'service_request_pricing_locked';
      end if;
      -- Depois de haver mestre/job, o cliente não pode trocar o que define o preço.
      if (new.catalog_id, new.fault_id, new.hours, new.category_id, new.district_id,
          new.urgency, new.urgency_chosen, new.fulfillment_mode)
         is distinct from
         (old.catalog_id, old.fault_id, old.hours, old.category_id, old.district_id,
          old.urgency, old.urgency_chosen, old.fulfillment_mode)
         and exists (select 1 from public.jobs j where j.request_id = old.id) then
        raise exception 'service_request_pricing_locked';
      end if;
    end if;
  end if;

  if tg_op = 'UPDATE'
     and (new.catalog_id, new.fault_id, new.hours, new.category_id, new.district_id,
          new.diagnostic_only, new.service_amount, new.pricing_mode, new.fulfillment_mode)
         is not distinct from
         (old.catalog_id, old.fault_id, old.hours, old.category_id, old.district_id,
          old.diagnostic_only, old.service_amount, old.pricing_mode, old.fulfillment_mode) then
    return new;
  end if;

  if new.catalog_id is not null then
    v_cat := public.catalog_item_for_pricing(new.catalog_id);
    if v_cat.id is null then
      raise exception 'catalog_item_unavailable';
    end if;
    new.pricing_mode := v_cat.pricing_mode;
    new.fulfillment_mode := v_cat.fulfillment_mode;
  else
    new.pricing_mode := case when new.fault_id is not null then 'fixed' else 'quote' end;
    new.fulfillment_mode := 'on_site';
  end if;

  if new.pricing_mode = 'hourly' then
    new.hours := least(greatest(coalesce(new.hours, 1), 1), 12);
  else
    new.hours := null;
  end if;

  if new.diagnostic_only then
    new.service_amount := 0;
  else
    new.service_amount := round(
      coalesce(public.service_amount_for(new.category_id, new.district_id, new.catalog_id, new.fault_id, null), 0)
      * coalesce(new.hours, 1),
      2
    );
  end if;

  return new;
end $$;

drop trigger if exists service_requests_pricing on public.service_requests;
create trigger service_requests_pricing
  before insert or update on public.service_requests
  for each row execute function public.trg_service_requests_pricing();

-- Pedidos ainda em curso: recalcular com as regras novas.
update public.service_requests
   set service_amount = -1
 where status in ('open', 'accepted', 'price_proposed', 'puxado', 'in_negotiation');

-- ── Deslocação depende do modo de execução ──────────────────────────────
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

  -- Online, cliente leva ao mestre ou estafeta (preço do próprio serviço): sem deslocação.
  if coalesce(v_req.fulfillment_mode, 'on_site') <> 'on_site' then
    return 0;
  end if;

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

  v_catalog := v_req.catalog_id;
  if v_catalog is null then
    select catalog_id into v_catalog
      from jobs
     where request_id = v_req.id
     order by created_at desc
     limit 1;
  end if;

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
    -- Só há deslocação/diagnóstico pago quando o mestre vai ao local.
    if coalesce(v_req.fulfillment_mode, 'on_site') <> 'on_site' then
      return 0;
    end if;
    v_rule := public.travel_rule_for(v_req.category_id, v_req.district_id, v_req.catalog_id);
  else
    v_rule := public.travel_rule_for(null, null, null);
  end if;

  return public.travel_amount_from_distance(0, v_rule);
end $$;

-- ── Total autoritativo ───────────────────────────────────────────────────
create or replace function public.compute_service_total(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req service_requests;
  v_cat service_catalog;
  v_mult numeric := 1;
  v_service numeric;
  v_travel numeric;
  v_base_total numeric;
  v_max_total numeric;
  v_proposal numeric;
  v_label text;
begin
  select * into v_req from service_requests where id = p_request;
  if not found then
    return jsonb_build_object(
      'service_amount', 0, 'travel_amount', 0, 'total_amount', 0,
      'fault_label', 'Pedido não encontrado', 'request_id', p_request
    );
  end if;

  if v_req.catalog_id is not null then
    select * into v_cat from service_catalog where id = v_req.catalog_id;
  end if;

  select f.label into v_label from service_faults f where f.id = v_req.fault_id;
  v_label := coalesce(v_label, v_cat.name);

  if v_req.diagnostic_only then
    v_travel := coalesce(public.diagnostic_fee_for_request(p_request), 0);
    return jsonb_build_object(
      'service_amount', 0,
      'travel_amount', v_travel,
      'total_amount', v_travel,
      'base_total', v_travel,
      'max_total', v_travel,
      'urgency_multiplier', 1,
      'fault_label', 'Deslocação e diagnóstico',
      'diagnostic', true,
      'fulfillment_mode', v_req.fulfillment_mode,
      'pricing_mode', v_req.pricing_mode,
      'hours', v_req.hours,
      'request_id', p_request
    );
  end if;

  if v_req.urgency_chosen then
    v_mult := public.urgency_multiplier_for(v_req.urgency);
  end if;

  v_service := round(coalesce(v_req.service_amount, 0) * v_mult, 2);
  v_travel := coalesce(public.calculate_travel_fee(p_request), 0);
  v_base_total := v_service + v_travel;

  v_max_total := v_base_total;
  if v_cat.id is not null and v_cat.max_labor is not null and v_cat.pricing_mode in ('hybrid', 'fixed', 'hourly') then
    v_max_total := greatest(
      v_base_total,
      round(v_cat.max_labor * coalesce(v_req.hours, 1) * v_mult, 2) + v_travel
    );
  end if;

  -- Última proposta do mestre actual (o cliente aceita/paga sobre ela).
  select pp.amount
    into v_proposal
    from job_price_proposals pp
    join jobs j on (pp.job_id = j.id or pp.job_id = j.request_id)
   where j.request_id = p_request
     and pp.proposed_by = j.provider_id
     and pp.amount > 0
   order by pp.created_at desc
   limit 1;

  if v_proposal is not null then
    v_travel := least(v_travel, v_proposal);
    v_service := v_proposal - v_travel;
  end if;

  if v_label is null then
    v_label := case when v_service > 0 then 'Serviço predefinido' else 'Serviço por definir' end;
  end if;

  return jsonb_build_object(
    'service_amount', v_service,
    'travel_amount', v_travel,
    'total_amount', v_service + v_travel,
    'base_total', v_base_total,
    'max_total', v_max_total,
    'proposal_amount', v_proposal,
    'urgency_multiplier', v_mult,
    'fault_label', v_label,
    'diagnostic', false,
    'fulfillment_mode', v_req.fulfillment_mode,
    'pricing_mode', v_req.pricing_mode,
    'hours', v_req.hours,
    'request_id', p_request
  );
end $$;

-- Limite para o mestre sem plano pago: tabela do catálogo/avaria (incluindo o
-- máximo da faixa), nunca a própria proposta.
create or replace function public.assert_plan_for_price(p_provider uuid, p_request uuid, p_amount numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_totals jsonb;
  v_total numeric := 0;
  v_budget numeric := 0;
  v_known boolean := false;
begin
  if p_amount is null or p_amount <= 0 then return; end if;

  if sandbox_active() and p_amount = coalesce(app_setting_numeric('sandbox_max_price', 11), 11) then
    return;
  end if;

  select coalesce(budget_max, 0) into v_budget from service_requests where id = p_request;
  begin
    v_totals := compute_service_total(p_request);
    v_total := greatest(
      coalesce((v_totals ->> 'base_total')::numeric, 0),
      coalesce((v_totals ->> 'max_total')::numeric, 0)
    );
  exception when others then
    v_total := 0;
  end;

  select exists (
    select 1 from service_requests r
      left join service_faults f on f.id = r.fault_id and f.active
      left join service_catalog s on s.id = r.catalog_id and s.active
     where r.id = p_request
       and (f.id is not null or (s.id is not null and s.pricing_mode <> 'quote'))
  ) into v_known;

  if v_known and p_amount <= greatest(v_total, v_budget) + 0.01 then
    return;
  end if;

  if not provider_has_active_paid_plan(p_provider) then
    raise exception 'paid_plan_required_for_non_catalog_above_budget';
  end if;
end $$;

-- ── Estimativa antes de criar o pedido ──────────────────────────────────
drop function if exists public.estimate_service_total(double precision, double precision, integer, uuid, uuid, integer, uuid);

create or replace function public.estimate_service_total(
  p_lat double precision,
  p_lng double precision,
  p_category_id integer,
  p_fault_id uuid default null,
  p_provider uuid default null,
  p_district_id integer default null,
  p_catalog uuid default null,
  p_hours numeric default 1,
  p_urgency text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cat service_catalog;
  v_client geography;
  v_provider uuid := p_provider;
  v_provider_loc geography;
  v_rule pricing_rules;
  v_distance_km numeric := 0;
  v_service numeric;
  v_travel numeric := 0;
  v_hours numeric := 1;
  v_mult numeric := 1;
  v_fulfillment text := 'on_site';
  v_label text;
begin
  if p_catalog is not null then
    select * into v_cat from service_catalog where id = p_catalog and active;
    if v_cat.id is not null then
      v_fulfillment := v_cat.fulfillment_mode;
      if v_cat.pricing_mode = 'hourly' then
        v_hours := least(greatest(coalesce(p_hours, 1), 1), 12);
      end if;
    end if;
  end if;

  if p_urgency in ('sos', 'today') then
    v_mult := public.urgency_multiplier_for(p_urgency::urgency_level);
  end if;

  if v_fulfillment = 'on_site' then
    v_rule := public.travel_rule_for(p_category_id, p_district_id, p_catalog);

    if p_lat is not null and p_lng is not null then
      v_client := ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography;

      if v_provider is null then
        select pp.provider_id into v_provider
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
         where provider_id = v_provider and location is not null
         order by updated_at desc
         limit 1;

        if v_provider_loc is null then
          select ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography into v_provider_loc
            from provider_profiles
           where profile_id = v_provider and lat is not null and lng is not null;
        end if;
      end if;

      if v_provider_loc is not null then
        v_distance_km := round(
          (ST_Distance(v_client, v_provider_loc) / 1000 * coalesce(v_rule.road_factor, 1.25))::numeric, 2
        );
      end if;
    end if;

    v_travel := public.travel_amount_from_distance(v_distance_km, v_rule);
  end if;

  v_service := round(
    coalesce(public.service_amount_for(p_category_id, p_district_id, p_catalog, p_fault_id, 0), 0)
    * v_hours * v_mult,
    2
  );

  if p_fault_id is not null then
    select f.label into v_label from service_faults f where f.id = p_fault_id and f.active;
  end if;
  v_label := coalesce(v_label, v_cat.name, 'Serviço por definir');

  return jsonb_build_object(
    'service_amount', coalesce(v_service, 0),
    'travel_amount', coalesce(v_travel, 0),
    'total_amount', coalesce(v_service, 0) + coalesce(v_travel, 0),
    'max_total', case
       when v_cat.max_labor is not null and v_cat.pricing_mode in ('hybrid', 'fixed', 'hourly')
         then round(v_cat.max_labor * v_hours * v_mult, 2) + coalesce(v_travel, 0)
       else null end,
    'urgency_multiplier', v_mult,
    'hours', case when v_cat.pricing_mode = 'hourly' then v_hours else null end,
    'pricing_mode', coalesce(v_cat.pricing_mode, case when p_fault_id is not null then 'fixed' else 'quote' end),
    'fulfillment_mode', v_fulfillment,
    'fault_label', v_label,
    'distance_km', v_distance_km,
    'provider_id', v_provider,
    'district_id', p_district_id,
    'catalog_id', p_catalog
  );
end $$;

revoke all on function public.estimate_service_total(double precision, double precision, integer, uuid, uuid, integer, uuid, numeric, text) from public, anon;
grant execute on function public.estimate_service_total(double precision, double precision, integer, uuid, uuid, integer, uuid, numeric, text) to authenticated, service_role;

-- ── Despacho: serviços online não dependem da distância ─────────────────
create or replace function public.nearby_providers(p_request uuid, p_radius_m integer, p_limit integer default 10)
returns table(provider_id uuid, distance_m integer, rating_avg numeric)
language sql
stable
security definer
set search_path = public
as $$
  select pr.provider_id,
         coalesce(ST_Distance(pr.location, r.location)::int, 0),
         pp.rating_avg
  from public.service_requests r
  join public.provider_presence pr
    on pr.is_online
   and pr.location is not null
   and pr.active_job_id is null
   and r.category_id = any(pr.categories)
   and (
     r.fulfillment_mode = 'remote'
     or (r.location is not null and ST_DWithin(pr.location, r.location, p_radius_m))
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

-- ── Jobs: o cliente não mexe em valores ─────────────────────────────────
create or replace function public.guard_jobs_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if auth.uid() is null or auth.uid() not in (old.client_id, old.provider_id) then
    return new;
  end if;

  if new.client_id is distinct from old.client_id
     or new.provider_id is distinct from old.provider_id
     or new.request_id is distinct from old.request_id
     or new.company_id is distinct from old.company_id
     or new.agreed_amount is distinct from old.agreed_amount
     or new.provider_payout_final is distinct from old.provider_payout_final
     or new.pricing_snapshot is distinct from old.pricing_snapshot
     or new.settled_at is distinct from old.settled_at
  then
    raise exception 'job_fields_immutable';
  end if;

  -- O valor proposto, o serviço e a deslocação são do mestre/servidor.
  if auth.uid() = old.client_id and auth.uid() is distinct from old.provider_id
     and (new.price_proposed is distinct from old.price_proposed
          or new.catalog_id is distinct from old.catalog_id
          or new.travel_fee is distinct from old.travel_fee
          or new.labor_amount is distinct from old.labor_amount
          or new.parts_amount is distinct from old.parts_amount)
  then
    raise exception 'job_fields_immutable';
  end if;

  return new;
end $$;

-- ── Propostas: valor e autor imutáveis depois de criadas ───────────────
create or replace function public.trg_job_price_proposals_immutable()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;

  if new.amount is distinct from old.amount
     or new.proposed_by is distinct from old.proposed_by
     or new.job_id is distinct from old.job_id
     or new.labor_amount is distinct from old.labor_amount
     or new.parts_amount is distinct from old.parts_amount
     or new.catalog_id is distinct from old.catalog_id
     or new.travel_credit is distinct from old.travel_credit
  then
    raise exception 'proposal_immutable';
  end if;

  return new;
end $$;

drop trigger if exists job_price_proposals_immutable on public.job_price_proposals;
create trigger job_price_proposals_immutable
  before update on public.job_price_proposals
  for each row execute function public.trg_job_price_proposals_immutable();

-- ── Propostas: corrige o trigger de turnos (0279) ───────────────────────
-- O CASE devolvia text e jobs.status é job_status: qualquer proposta feita
-- pela app (mestre ou cliente) falhava com "expression is of type text".
create or replace function public.trg_job_price_proposals_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job jobs;
  v_actor uuid;
  v_next text;
  v_rounds smallint;
  v_max smallint;
begin
  select j.* into v_job
    from jobs j where j.id = new.job_id or j.request_id = new.job_id
   order by case when j.id = new.job_id then 0 else 1 end
   limit 1;

  if not found then return new; end if;
  v_actor := acting_user();
  if v_actor is null then return new; end if;

  -- Só a criação de uma proposta mexe no turno; mudanças de estado não.
  if tg_op = 'UPDATE' then return new; end if;

  if v_actor = v_job.provider_id then
    if coalesce(v_job.turn_owner, '') <> 'provider' then
      raise exception 'not_your_turn';
    end if;
    perform assert_plan_for_price(v_job.provider_id, v_job.request_id, new.amount);
    v_next := 'client';
  elsif v_actor = v_job.client_id then
    if coalesce(v_job.turn_owner, '') <> 'client' then
      raise exception 'not_your_turn';
    end if;
    select negotiation_rounds, negotiation_max_rounds(v_job.id)
      into v_rounds, v_max
      from jobs where id = v_job.id;
    if coalesce(v_rounds, 0) >= coalesce(v_max, 3) then
      raise exception 'max_rounds_reached';
    end if;
    v_next := 'provider';
  else
    raise exception 'not_a_participant';
  end if;

  update jobs
     set turn_owner = v_next,
         negotiation_state = case v_next when 'client' then 'aguardando_cliente' else 'aguardando_mestre' end,
         turn_expires_at = now() + interval '5 minutes',
         negotiation_rounds = coalesce(negotiation_rounds, 0) + case when v_next = 'provider' then 1 else 0 end,
         last_activity_at = now(),
         status = (case v_next when 'client' then 'price_proposed' else 'puxado' end)::job_status,
         price_proposed = case when v_next = 'client' then new.amount else price_proposed end,
         updated_at = now()
   where id = v_job.id;

  if v_job.request_id is not null then
    update service_requests
       set status = (case v_next when 'client' then 'price_proposed' else 'puxado' end)::request_status,
           updated_at = now()
     where id = v_job.request_id;
  end if;

  return new;
end $$;
