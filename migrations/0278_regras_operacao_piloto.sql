-- 0278: regras de operação do piloto
--  * saldo a zero bloqueia novos pedidos (mesmo em sandbox);
--  * o mestre só recebe pedidos cuja carteira cobre a comissão;
--  * um turno por vez: enquanto se espera resposta, a outra parte não age;
--  * um pedido aceite desaparece dos outros mestres e a prioridade dos planos é aplicada;
--  * orçamentos acima do catálogo/só por mestres com plano pago.

-- ===== 1. Actores -----------------------------------------------------------
create or replace function acting_user()
returns uuid language sql stable set search_path = public as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

create or replace function provider_has_active_paid_plan(p_provider uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1
      from subscriptions s
      join plans p on p.id = s.plan_id
     where s.provider_id = p_provider
       and s.status = 'active'
       and s.ends_at > now()
       and p.is_active
       and p.price > 0
  )
$$;

-- ===== 2. Taxa e cobertura -------------------------------------------------
create or replace function commission_rate_for_provider(p_provider uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  v_active boolean;
  v_services int;
  v_rate numeric;
begin
  select exists (
    select 1 from provider_profiles
     where profile_id = p_provider and trial_ends_at is not null and trial_ends_at > now()
  ) into v_active;

  select count(*)::int into v_services
    from jobs where provider_id = p_provider and status = 'completed';

  v_rate := case
    when v_active and v_services < coalesce(app_setting_int('trial_services', 5), 5)
      then app_setting_numeric('trial_commission_rate', 0.10)
    else app_setting_numeric('commission_rate', 0.20)
  end;

  if v_rate is null or v_rate <= 0 or v_rate > 1 then
    v_rate := 0.20;
  end if;
  return v_rate;
end $$;

create or replace function commission_needed(p_provider uuid, p_request uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  v_total numeric;
  v_rate numeric;
begin
  if sandbox_active() then
    v_total := coalesce(app_setting_numeric('sandbox_max_price', 11), 11);
  else
    begin
      v_total := coalesce((compute_service_total(p_request) ->> 'total_amount')::numeric, 0);
    exception when others then
      v_total := 0;
    end;
  end if;

  v_rate := commission_rate_for_provider(p_provider);
  return round(v_total * v_rate, 2);
end $$;

-- Saldo zero bloqueia, sempre. Dívida pendente bloqueia, sempre.
create or replace function master_can_operate(p_provider uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select balance from wallets where profile_id = p_provider), 0) > 0
     and coalesce((select platform_debt from wallets where profile_id = p_provider), 0) <= 0
     and (
       not app_setting_bool('master_min_balance_enforced', true)
       or coalesce((select balance from wallets where profile_id = p_provider), 0)
          >= coalesce(master_min_balance(), 0)
     )
$$;

create or replace function provider_can_take_request(p_provider uuid, p_request uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select master_can_operate(p_provider)
     and coalesce((select balance from wallets where profile_id = p_provider), 0)
         >= coalesce(commission_needed(p_provider, p_request), 0)
$$;

create or replace function provider_can_accept(p_provider uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select not profile_on_cooldown(p_provider) and master_can_operate(p_provider)
$$;

-- ===== 3. Catálogo / plano -------------------------------------------------
create or replace function assert_plan_for_price(
  p_provider uuid, p_request uuid, p_amount numeric
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_total numeric := 0;
  v_budget numeric := 0;
  v_limit numeric;
  v_known boolean := false;
begin
  if p_amount is null or p_amount <= 0 then return; end if;

  -- No piloto o valor é fixo de MT 11; não pode ser usado para burlar a regra
  -- fora do sandbox porque o próprio trigger do sandbox limita o valor.
  if sandbox_active() and p_amount = coalesce(app_setting_numeric('sandbox_max_price', 11), 11) then
    return;
  end if;

  select coalesce(budget_max, 0) into v_budget from service_requests where id = p_request;
  begin
    v_total := coalesce((compute_service_total(p_request) ->> 'total_amount')::numeric, 0);
  exception when others then
    v_total := 0;
  end;

  select exists (
    select 1 from service_faults f
      join service_requests r on r.fault_id = f.id
     where r.id = p_request and f.active
  ) into v_known;

  v_limit := greatest(v_total, coalesce(v_budget, 0));
  if v_known and p_amount <= v_limit + 0.01 then
    return;
  end if;

  if not provider_has_active_paid_plan(p_provider) then
    raise exception 'paid_plan_required_for_non_catalog_above_budget';
  end if;
end $$;

-- ===== 4. Despacho com cobertura e prioridade -----------------------------
create or replace function nearby_providers(p_request uuid, p_radius_m int, p_limit int default 10)
returns table (provider_id uuid, distance_m int, rating_avg numeric)
language sql stable security definer set search_path = public as $$
  select pr.provider_id,
         ST_Distance(pr.location, r.location)::int,
         pp.rating_avg
  from service_requests r
  join provider_presence pr
    on pr.is_online
   and pr.updated_at > now() - interval '90 seconds'
   and pr.active_job_id is null
   and r.category_id = any(pr.categories)
   and ST_DWithin(pr.location, r.location, p_radius_m)
  join provider_profiles pp
    on pp.profile_id = pr.provider_id
   and pp.is_published and pp.is_available and pp.verification = 'approved'
  where r.id = p_request
    and provider_can_take_request(pr.provider_id, r.id)
    and not exists (select 1 from request_offers o
                    where o.request_id = r.id and o.provider_id = pr.provider_id)
  order by provider_priority_score(pr.provider_id, r.client_id) desc,
           ST_Distance(pr.location, r.location),
           pp.rating_avg desc
  limit p_limit;
$$;

-- ===== 5. Aceite: turno do mestre, concorrência fechada -------------------
create or replace function accept_offer(p_offer uuid, p_eta_s int default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_o request_offers; v_r service_requests; v_job uuid; v_actor uuid;
begin
  v_actor := acting_user();
  if v_actor is null then raise exception 'authentication_required'; end if;

  select * into v_o from request_offers
   where id = p_offer and provider_id = v_actor for update;
  if not found or v_o.status not in ('sent','viewed') or v_o.expires_at < now() then
    raise exception 'offer_unavailable';
  end if;

  select * into v_r from service_requests where id = v_o.request_id for update;
  if v_r.status <> 'open' then raise exception 'request_taken'; end if;
  if not provider_can_take_request(v_actor, v_r.id) then
    raise exception 'wallet_cannot_cover_commission';
  end if;
  if exists (select 1 from provider_presence
              where provider_id = v_actor and active_job_id is not null) then
    raise exception 'provider_busy';
  end if;

  update request_offers set status='accepted', responded_at=now(),
      eta_s = coalesce(p_eta_s, eta_s) where id = v_o.id;
  update request_offers set status='cancelled', responded_at=now()
   where request_id = v_o.request_id and id <> v_o.id and status in ('sent','viewed');

  update service_requests
     set status='accepted', target_provider_id = v_actor, updated_at = now()
   where id = v_o.request_id;

  insert into jobs(
    request_id, client_id, provider_id, status, accepted_at, arrival_eta_s,
    pickup_location, turn_owner, negotiation_state, turn_expires_at,
    last_activity_at, updated_at
  )
  values (
    v_r.id, v_r.client_id, v_actor, 'accepted', now(),
    coalesce(p_eta_s, v_o.eta_s), v_r.location,
    'provider', 'aguardando_mestre', now() + interval '5 minutes',
    now(), now()
  )
  returning id into v_job;

  update provider_presence set active_job_id = v_job where provider_id = v_actor;
  return v_job;
end $$;

grant execute on function accept_offer(uuid, int) to authenticated;

-- O fluxo manual também cria jobs directamente: Garante o turno inicial.
create or replace function trg_jobs_initial_turn()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.turn_owner is null and new.status in ('accepted','requested') then
    new.turn_owner := 'provider';
    new.negotiation_state := 'aguardando_mestre';
    new.turn_expires_at := now() + interval '5 minutes';
  end if;
  if new.last_activity_at is null then
    new.last_activity_at := now();
  end if;
  return new;
end $$;

drop trigger if exists jobs_initial_turn on jobs;
create trigger jobs_initial_turn
  before insert on jobs
  for each row execute function trg_jobs_initial_turn();

-- Um mestre aceite desaparece para os rivais, mesmo no fluxo manual.
create unique index if not exists request_offers_one_accepted
  on request_offers(request_id) where status = 'accepted';

create or replace function trg_request_offers_single_winner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted' then
    update request_offers
       set status = 'cancelled', responded_at = coalesce(responded_at, now())
     where request_id = new.request_id
       and id <> new.id
       and status in ('sent','viewed');
  end if;
  return new;
end $$;

drop trigger if exists request_offers_single_winner on request_offers;
create trigger request_offers_single_winner
  before update of status on request_offers
  for each row execute function trg_request_offers_single_winner();

-- ===== 6. Turno obrigatório ------------------------------------------------
create or replace function set_negotiation_turn(
  p_job uuid, p_owner text, p_is_counter boolean default false
)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_job jobs;
  v_actor uuid;
  v_rounds smallint;
  v_max smallint;
begin
  if p_owner not in ('client','provider') then raise exception 'invalid_owner'; end if;

  select * into v_job from jobs where id = p_job for update;
  if not found then return; end if;
  v_actor := acting_user();

  -- Chamadas de servidor (webhooks/cron) podem encerrar/libertar turnos.
  if v_actor is not null
     and v_job.negotiation_state not in ('acordado','expirado_mestre','expirado_cliente','pagamento_em_curso') then
    if coalesce(v_job.turn_owner, '') = '' then
      raise exception 'no_active_turn';
    end if;
    if (v_job.turn_owner = 'provider' and v_actor <> v_job.provider_id)
       or (v_job.turn_owner = 'client' and v_actor <> v_job.client_id) then
      if p_owner <> v_job.turn_owner then
        raise exception 'not_your_turn';
      end if;
    end if;
  end if;

  -- A app antiga volta a chamar depois da transição feita pelo trigger:
  -- nesse caso é um no-op seguro.
  if v_job.turn_owner = p_owner then
    return;
  end if;

  if p_is_counter then
    select negotiation_rounds, negotiation_max_rounds(p_job) into v_rounds, v_max
      from jobs where id = p_job;
    if coalesce(v_rounds, 0) >= coalesce(v_max, 3) then
      raise exception 'max_rounds_reached';
    end if;
  end if;

  update jobs
     set turn_owner = p_owner,
         turn_expires_at = now() + interval '5 minutes',
         negotiation_state = case p_owner when 'client' then 'aguardando_cliente' else 'aguardando_mestre' end,
         negotiation_rounds = coalesce(negotiation_rounds, 0) + case when p_is_counter then 1 else 0 end,
         last_activity_at = now(),
         updated_at = now()
   where id = p_job;
end $$;

grant execute on function set_negotiation_turn(uuid, text, boolean) to authenticated;

-- Bloqueia propostas/escritas fora do turno e aplica a regra de plano.
create or replace function trg_job_price_proposals_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_job jobs;
  v_actor uuid;
  v_next text;
  v_request uuid;
begin
  select j.* into v_job
    from jobs j where j.id = new.job_id or j.request_id = new.job_id
   order by case when j.id = new.job_id then 0 else 1 end
   limit 1;

  if not found then return new; end if;
  v_actor := acting_user();
  if v_actor is null then return new; end if;

  if v_actor = v_job.provider_id then
    if coalesce(v_job.turn_owner, '') <> 'provider' then
      raise exception 'not_your_turn';
    end if;
    v_request := v_job.request_id;
    perform assert_plan_for_price(v_job.provider_id, v_request, new.amount);
    v_next := 'client';
  elsif v_actor = v_job.client_id then
    if coalesce(v_job.turn_owner, '') <> 'client' then
      raise exception 'not_your_turn';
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
         status = case v_next when 'client' then 'price_proposed' else 'puxado' end,
         price_proposed = case when v_next = 'client' then new.amount else price_proposed end,
         updated_at = now()
   where id = v_job.id;

  if v_job.request_id is not null then
    update service_requests
       set status = case v_next when 'client' then 'price_proposed' else 'puxado' end,
           updated_at = now()
     where id = v_job.request_id;
  end if;

  return new;
end $$;

drop trigger if exists job_price_proposals_guard on job_price_proposals;
create trigger job_price_proposals_guard
  before insert or update of amount, description on job_price_proposals
  for each row execute function trg_job_price_proposals_guard();

-- jobs.price_proposed não pode ser usado para saltar o bloqueio de plano.
create or replace function trg_jobs_price_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid;
begin
  if new.price_proposed is distinct from old.price_proposed and new.price_proposed is not null then
    v_actor := acting_user();
    if v_actor is not null and v_actor = new.provider_id then
      perform assert_plan_for_price(new.provider_id, new.request_id, new.price_proposed);
    end if;
  end if;
  return new;
end $$;

drop trigger if exists jobs_price_guard on jobs;
create trigger jobs_price_guard
  before update of price_proposed on jobs
  for each row execute function trg_jobs_price_guard();

-- Aceitar um pedido sem cobertura (fluxo manual) continua bloqueado.
create or replace function trg_service_requests_accept_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_actor uuid;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    v_actor := acting_user();
    if v_actor is not null and v_actor = new.target_provider_id then
      if not provider_can_take_request(v_actor, new.id) then
        raise exception 'wallet_cannot_cover_commission';
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists service_requests_accept_guard on service_requests;
create trigger service_requests_accept_guard
  before update of status, target_provider_id on service_requests
  for each row execute function trg_service_requests_accept_guard();

-- Qualquer acção relevante reinicia o relógio de inactividade.
create or replace function trg_jobs_touch_activity()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.last_activity_at := now();
  if new.status in ('en_route','arrived','in_service','awaiting_confirmation','completed') then
    new.turn_owner := null;
    new.turn_expires_at := null;
    if new.negotiation_state not in ('acordado') then
      new.negotiation_state := 'acordado';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists jobs_touch_activity on jobs;
create trigger jobs_touch_activity
  before update of status, price_proposed, agreed_amount on jobs
  for each row execute function trg_jobs_touch_activity();

revoke all on function acting_user() from public, anon, authenticated;
revoke all on function commission_rate_for_provider(uuid) from public, anon, authenticated;
revoke all on function commission_needed(uuid, uuid) from public, anon, authenticated;
revoke all on function assert_plan_for_price(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function provider_has_active_paid_plan(uuid) to authenticated;
grant execute on function provider_can_take_request(uuid, uuid) to authenticated;
