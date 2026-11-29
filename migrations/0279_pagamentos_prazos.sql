-- 0279: pagamentos, comissão sobre o total e prazos do piloto
--  * comissão incide sobre serviço + deslocação (valor total cobrado);
--  * ganhos disponíveis mostram o valor integral libertado; a comissão é
--    debitada do saldo de operação (dívida se não houver saldo);
--  * um pagamento 'processing' só pode ser marcado como falhado após 2 min;
--  * 5 min sem acção e sem dinheiro: desfazer; pago e mestre sem resposta em
--    10 min: desfazer, debitar a percentagem e devolver tudo ao cliente;
--    cliente demorar >15 min depois de pago: desfazer, devolver 80% e
--    reter 20% na plataforma.

-- ===== 1. Taxa segura (nunca zero) -----------------------------------------
create or replace function safe_commission_rate(
  p_provider uuid, p_stored numeric default null
)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v_rate numeric;
begin
  v_rate := coalesce(p_stored, commission_rate_for_provider(p_provider));
  if v_rate is null or v_rate <= 0 or v_rate > 1 then
    v_rate := commission_rate_for_provider(p_provider);
  end if;
  if v_rate is null or v_rate <= 0 or v_rate > 1 then
    v_rate := 0.20;
  end if;
  return v_rate;
end $$;

-- Débito da comissão no saldo de operação. Se o saldo não cobrir, fica dívida
-- (nunca saldo negativo) para o mestre não voltar a operar sem regularizar.
create or replace function debit_operation_commission(
  p_provider uuid, p_job uuid, p_amount numeric,
  p_description text, p_meta jsonb default '{}'::jsonb
)
returns numeric language plpgsql security definer set search_path = public as $$
declare
  v_bal numeric;
  v_take numeric;
  v_debt numeric;
  v_meta jsonb := coalesce(p_meta, '{}'::jsonb) || jsonb_build_object('job_id', p_job, 'bucket', 'operation');
begin
  if p_amount is null or p_amount <= 0 then return 0; end if;

  insert into wallets(profile_id) values (p_provider)
    on conflict (profile_id) do nothing;

  select balance into v_bal from wallets where profile_id = p_provider for update;
  v_take := least(greatest(coalesce(v_bal, 0), 0), p_amount);
  v_debt := round(p_amount - v_take, 2);

  if v_take > 0 then
    update wallets
       set balance = round(balance - v_take, 2), updated_at = now()
     where profile_id = p_provider;

    insert into wallet_transactions(
      profile_id, type, amount, balance_after, description, meta
    ) values (
      p_provider, 'job_commission', -v_take, round(coalesce(v_bal, 0) - v_take, 2),
      p_description, v_meta
    );
  end if;

  if v_debt > 0 then
    update wallets
       set platform_debt = coalesce(platform_debt, 0) + v_debt, updated_at = now()
     where profile_id = p_provider;

    insert into wallet_transactions(
      profile_id, type, amount, balance_after, description, meta
    ) values (
      p_provider, 'job_commission', 0, round(coalesce(v_bal, 0) - v_take, 2),
      p_description || ' — em dívida', v_meta || jsonb_build_object('debt', v_debt)
    );
  end if;

  return v_take;
end $$;

-- ===== 2. Libertação: valor integral para ganhos, comissão na operação -----
create or replace function release_job_payment(p_job uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pay job_payments;
  v_total numeric;
  v_travel_charges numeric := 0;
  v_base numeric;
  v_rate numeric;
  v_commission numeric;
  v_payout numeric;
  v_debited numeric;
begin
  select * into v_pay
    from job_payments
   where job_id = p_job and status = 'held'
   for update;

  if not found then return; end if;

  v_total := coalesce(v_pay.amount, 0);
  -- Se a deslocação foi cobrada à parte, não pode ser paga duas vezes nem
  -- sofrer comissão duas vezes.
  select coalesce(sum(amount), 0) into v_travel_charges
    from job_charges
   where job_id = p_job and kind = 'travel' and status in ('held','disputed');

  v_payout := greatest(round(v_total - v_travel_charges, 2), 0);
  v_base := case when v_travel_charges > 0 then v_payout else v_total end;
  v_rate := safe_commission_rate(v_pay.provider_id, v_pay.commission_rate);
  v_commission := coalesce(nullif(v_pay.commission_amount, 0), round(v_base * v_rate, 2));
  if v_travel_charges > 0 then
    v_commission := round(v_base * v_rate, 2);
  end if;
  if v_commission <= 0 and v_base > 0 then v_commission := 0.01; end if;
  if v_commission > v_base then v_commission := v_base; end if;

  insert into wallets(profile_id) values (v_pay.provider_id)
    on conflict (profile_id) do nothing;

  v_debited := debit_operation_commission(
    v_pay.provider_id, p_job, v_commission,
    'Comissão da plataforma sobre o total do serviço',
    jsonb_build_object(
      'source', 'service',
      'commission_base', v_base,
      'commission_rate', v_rate,
      'total', v_total
    )
  );

  update job_payments
     set status = 'released',
         released_at = now(),
         commission_rate = v_rate,
         commission_amount = v_commission,
         commission_from_wallet = v_debited,
         provider_payout = v_payout,
         pricing_snapshot = coalesce(pricing_snapshot, '{}'::jsonb) || jsonb_build_object(
           'commission_base', v_base,
           'commission_rate', v_rate,
           'total_released', v_payout
         )
   where id = v_pay.id;

  -- O mestre recebe o valor integral do serviço libertado.
  perform wallet_apply_earnings(
    v_pay.provider_id,
    'job_payout',
    v_payout,
    'Serviço concluído',
    null,
    jsonb_build_object(
      'job_id', p_job,
      'source', 'service',
      'total', v_total,
      'commission', v_commission,
      'commission_bucket', 'operation'
    )
  );

  if v_commission > 0 then
    insert into platform_revenue(kind, amount, job_id, profile_id)
    values ('commission', v_commission, p_job, v_pay.provider_id);
  end if;

  update jobs
     set status = 'completed',
         completed_at = coalesce(completed_at, now()),
         settled_at = coalesce(settled_at, now()),
         provider_payout_final = coalesce(provider_payout_final, 0) + v_payout
   where id = p_job;

  update provider_presence
     set active_job_id = null
   where active_job_id = p_job;
end $$;

create or replace function release_job_addenda(p_job uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row job_addenda;
  v_provider uuid;
  v_total numeric;
  v_rate numeric;
  v_commission numeric;
  v_debited numeric;
  v_released numeric := 0;
begin
  select provider_id into v_provider from jobs where id = p_job;
  if v_provider is null then return 0; end if;

  insert into wallets(profile_id) values (v_provider)
    on conflict (profile_id) do nothing;

  for v_row in
    select * from job_addenda
     where job_id = p_job and status = 'held'
     order by created_at
     for update
  loop
    v_total := coalesce(v_row.amount, 0);
    v_rate := safe_commission_rate(v_provider, v_row.commission_rate);
    v_commission := coalesce(nullif(v_row.commission_amount, 0), round(v_total * v_rate, 2));
    if v_commission <= 0 and v_total > 0 then v_commission := 0.01; end if;
    if v_commission > v_total then v_commission := v_total; end if;

    v_debited := debit_operation_commission(
      v_provider, p_job, v_commission,
      'Comissão da plataforma sobre aditamento',
      jsonb_build_object(
        'source', 'addendum',
        'addendum_id', v_row.id,
        'commission_base', v_total,
        'commission_rate', v_rate
      )
    );

    update job_addenda
       set status = 'released',
           released_at = now(),
           commission_rate = v_rate,
           commission_amount = v_commission,
           commission_from_wallet = v_debited,
           provider_payout = v_total
     where id = v_row.id;

    perform wallet_apply_earnings(
      v_provider, 'job_payout', v_total, 'Aditamento de serviço', null,
      jsonb_build_object(
        'job_id', p_job, 'addendum_id', v_row.id, 'source', 'addendum',
        'total', v_total, 'commission', v_commission,
        'commission_bucket', 'operation'
      )
    );

    if v_commission > 0 then
      insert into platform_revenue(kind, amount, job_id, profile_id, job_addenda_id)
      values ('commission', v_commission, p_job, v_provider, v_row.id);
    end if;

    v_released := v_released + v_total;
  end loop;

  if v_released > 0 then
    update jobs
       set provider_payout_final = coalesce(provider_payout_final, 0) + v_released
     where id = p_job;
  end if;

  return v_released;
end $$;

create or replace function release_job_charges(p_job uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row job_charges;
  v_provider uuid;
  v_total numeric;
  v_rate numeric;
  v_commission numeric;
  v_debited numeric;
  v_released numeric := 0;
begin
  select provider_id into v_provider from jobs where id = p_job;
  if v_provider is null then return 0; end if;

  insert into wallets(profile_id) values (v_provider)
    on conflict (profile_id) do nothing;

  for v_row in
    select * from job_charges
     where job_id = p_job and status = 'held'
     order by created_at
     for update
  loop
    v_total := coalesce(v_row.amount, 0);
    v_rate := safe_commission_rate(v_provider, v_row.commission_rate);
    v_commission := coalesce(nullif(v_row.commission_amount, 0), round(v_total * v_rate, 2));
    if v_commission <= 0 and v_total > 0 then v_commission := 0.01; end if;
    if v_commission > v_total then v_commission := v_total; end if;

    v_debited := debit_operation_commission(
      v_provider, p_job, v_commission,
      case when v_row.kind = 'travel'
           then 'Comissão da plataforma sobre deslocação'
           else 'Comissão da plataforma sobre reclassificação' end,
      jsonb_build_object(
        'source', v_row.kind,
        'charge_id', v_row.id,
        'commission_base', v_total,
        'commission_rate', v_rate
      )
    );

    update job_charges
       set status = 'released',
           released_at = now(),
           commission_rate = v_rate,
           commission_amount = v_commission,
           provider_payout = v_total,
           metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
             'commission_from_wallet', v_debited
           )
     where id = v_row.id;

    perform wallet_apply_earnings(
      v_provider, 'job_payout', v_total,
      case when v_row.kind = 'travel' then 'Taxa de deslocação' else 'Ajuste de serviço' end,
      null,
      jsonb_build_object(
        'job_id', p_job, 'charge_id', v_row.id, 'source', v_row.kind,
        'total', v_total, 'commission', v_commission,
        'commission_bucket', 'operation'
      )
    );

    if v_commission > 0 then
      insert into platform_revenue(kind, amount, job_id, profile_id, job_charge_id)
      values ('commission', v_commission, p_job, v_provider, v_row.id);
    end if;

    v_released := v_released + v_total;
  end loop;

  if v_released > 0 then
    update jobs
       set provider_payout_final = coalesce(provider_payout_final, 0) + v_released
     where id = p_job;
  end if;

  return v_released;
end $$;

-- ===== 3. Estorno com retenção (cliente demorou >15 min) -------------------
create or replace function refund_held_job_payment_full(
  p_job uuid,
  p_destination text default 'wallet',
  p_retain_pct numeric default 0,
  p_reason text default 'estorno'
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_pay job_payments;
  v_add numeric := 0;
  v_charges numeric := 0;
  v_total numeric;
  v_retained numeric;
  v_refund numeric;
  v_refund_id uuid;
  v_pct numeric;
begin
  if p_destination not in ('wallet','paysuite') then
    raise exception 'invalid_destination';
  end if;

  select * into v_pay from job_payments
   where job_id = p_job and status in ('held','disputed')
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'payment_not_held');
  end if;

  select coalesce(sum(amount), 0) into v_add
    from job_addenda
   where job_id = p_job and status in ('held','disputed');
  select coalesce(sum(amount), 0) into v_charges
    from job_charges
   where job_id = p_job and status in ('held','disputed');

  v_total := round(coalesce(v_pay.amount, 0) + v_add + v_charges, 2);
  -- Nunca reter mais de 20%; 20% é a regra do piloto.
  v_pct := least(greatest(coalesce(p_retain_pct, 0), 0), 0.20);
  v_retained := round(v_total * v_pct, 2);
  v_refund := round(v_total - v_retained, 2);

  update job_payments
     set status = case when v_retained > 0 then 'partially_refunded' else 'refunded' end,
         refunded_at = now()
   where id = v_pay.id;

  update job_addenda
     set status = 'refunded', refunded_at = now()
   where job_id = p_job and status in ('held','disputed');

  update job_charges
     set status = 'refunded', refunded_at = now()
   where job_id = p_job and status in ('held','disputed');

  insert into job_refunds(
    job_id, client_id, amount, destination, status, method, msisdn,
    payment_id, reason
  ) values (
    p_job, v_pay.client_id, v_refund, p_destination,
    case when p_destination = 'wallet' then 'completed' else 'pending' end,
    v_pay.method, v_pay.msisdn, v_pay.provider_payment_id, p_reason
  ) returning id into v_refund_id;

  if p_destination = 'wallet' and v_refund > 0 then
    insert into wallets(profile_id) values (v_pay.client_id)
      on conflict (profile_id) do nothing;
    perform wallet_apply(
      v_pay.client_id, 'refund', v_refund, 'Estorno de pedido cancelado', null,
      jsonb_build_object('job_id', p_job, 'refund_id', v_refund_id)
    );
  end if;

  if v_retained > 0 then
    insert into platform_revenue(kind, amount, job_id, profile_id)
    values ('client_delay_retention', v_retained, p_job, v_pay.client_id);
  end if;

  return jsonb_build_object(
    'ok', true,
    'total', v_total,
    'refund_amount', v_refund,
    'retained_amount', v_retained,
    'destination', p_destination,
    'refund_id', v_refund_id
  );
end $$;

create or replace function refund_held_job_payment_retention(
  p_job uuid, p_destination text default 'wallet'
)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return refund_held_job_payment_full(
    p_job, p_destination, 0.20, 'cliente_excedeu_15_min'
  );
end $$;

-- ===== 4. Tolerância de 2 min para pagamentos em processamento ------------
create or replace function processing_grace_minutes()
returns integer language sql stable security definer set search_path = public as $$
  select greatest(app_setting_int('payment_processing_grace_minutes', 2), 2)
$$;

create or replace function expire_processing_payments()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_row record;
  v_count integer := 0;
begin
  for v_row in
    select jp.id, jp.job_id, j.client_id, jp.amount
      from job_payments jp
      join jobs j on j.id = jp.job_id
     where jp.status = 'pending_payment'
       and jp.created_at < now() - make_interval(mins => processing_grace_minutes())
     for update of jp skip locked
  loop
    update job_payments
       set status = 'failed'
     where id = v_row.id and status = 'pending_payment';

    insert into notifications(profile_id, type, title, body, data)
    values (
      v_row.client_id, 'payment_failed', 'Pagamento não concluído',
      'O pagamento de MT ' || coalesce(v_row.amount, 0) || ' não foi confirmado após ' ||
      processing_grace_minutes() || ' minutos. Podes tentar novamente.',
      jsonb_build_object('job_id', v_row.job_id)
    );

    v_count := v_count + 1;
  end loop;

  return v_count;
end $$;

-- ===== 5. Expiração por regra: 5 / 10 / 15 minutos ------------------------
create or replace function expire_requests_by_rules()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_job jobs;
  v_pay job_payments;
  v_pct numeric;
  v_fine numeric;
  v_refund jsonb;
  v_canceled5 int := 0;
  v_canceled10 int := 0;
  v_canceled15 int := 0;
begin
  -- (a) Sem dinheiro pago e sem acção durante 5 minutos: desfazer.
  for v_job in
    select j.* from jobs j
     where j.status in ('accepted','price_proposed','puxado')
       and not exists (
         select 1 from job_payments p
          where p.job_id = j.id and p.status in ('held','released','disputed')
       )
       and coalesce(j.last_activity_at, j.updated_at, j.created_at)
           < now() - interval '5 minutes'
     for update of j skip locked
  loop
    update job_price_proposals
       set status = 'withdrawn'
     where job_id = v_job.id and status = 'pending';

    update jobs
       set status = 'cancelled',
           cancel_reason = 'expirado_5min_sem_pagamento',
           negotiation_state = 'expirado_sem_pagamento',
           turn_owner = null,
           turn_expires_at = null,
           updated_at = now()
     where id = v_job.id;

    if v_job.request_id is not null then
      update service_requests
         set status = 'cancelled', target_provider_id = null, updated_at = now()
       where id = v_job.request_id
         and status in ('accepted','price_proposed','puxado','in_negotiation');
    end if;

    update provider_presence set active_job_id = null where active_job_id = v_job.id;

    insert into notifications(profile_id, type, title, body, data)
    values
      (v_job.client_id, 'job_cancelled', 'Pedido desfeito',
       'Passaram 5 minutos sem acordo nem pagamento. O pedido foi cancelado.',
       jsonb_build_object('job_id', v_job.id, 'reason', 'expirado_5min_sem_pagamento')),
      (v_job.provider_id, 'job_cancelled', 'Pedido desfeito',
       'Passaram 5 minutos sem resposta. O pedido foi cancelado.',
       jsonb_build_object('job_id', v_job.id, 'reason', 'expirado_5min_sem_pagamento'));

    v_canceled5 := v_canceled5 + 1;
  end loop;

  -- (b) Pago e o mestre não responde em 10 minutos: desfazer, debitar a
  --     percentagem da carteira de operação e devolver tudo ao cliente.
  for v_job in
    select j.* from jobs j
      join job_payments p on p.job_id = j.id and p.status = 'held'
     where j.status = 'price_agreed'
       and coalesce(p.held_at, j.updated_at) < now() - interval '10 minutes'
     for update of j skip locked
  loop
    select * into v_pay from job_payments where job_id = v_job.id and status = 'held';

    v_pct := coalesce(
      nullif(v_pay.commission_amount, 0),
      round(coalesce(v_pay.amount, 0) * safe_commission_rate(v_job.provider_id, v_pay.commission_rate), 2)
    );
    if v_pct <= 0 and coalesce(v_pay.amount, 0) > 0 then v_pct := 0.01; end if;

    v_fine := charge_master_fine(
      v_job.provider_id, v_job.id, 'mestre_sem_resposta_pago', v_pct
    );
    v_refund := refund_held_job_payment_full(v_job.id, 'wallet', 0, 'mestre_sem_resposta_10min');

    update jobs
       set status = 'cancelled',
           cancel_reason = 'expirado_10min_mestre',
           negotiation_state = 'expirado_mestre',
           turn_owner = null,
           turn_expires_at = null,
           updated_at = now()
     where id = v_job.id;

    if v_job.request_id is not null then
      update service_requests
         set status = 'cancelled', target_provider_id = null, updated_at = now()
       where id = v_job.request_id;
    end if;

    update provider_presence set active_job_id = null where active_job_id = v_job.id;

    insert into notifications(profile_id, type, title, body, data)
    values
      (v_job.client_id, 'refund_completed', 'Pedido cancelado e valor devolvido',
       'O mestre não respondeu a tempo. O valor pago foi devolvido na íntegra.',
       jsonb_build_object('job_id', v_job.id, 'refund', v_refund)),
      (v_job.provider_id, 'job_cancelled', 'Pedido cancelado',
       'Não respondeste em 10 minutos após o pagamento. Foi-te debitada a percentagem da plataforma.',
       jsonb_build_object('job_id', v_job.id, 'debited', v_fine, 'percent', v_pct));

    v_canceled10 := v_canceled10 + 1;
  end loop;

  -- (c) Cliente demora >15 min depois de pago: devolver 80%, reter 20%.
  for v_job in
    select j.* from jobs j
      join job_payments p on p.job_id = j.id and p.status in ('held','disputed')
     where j.status in ('en_route','arrived','awaiting_confirmation')
       and coalesce(j.updated_at, p.held_at) < now() - interval '15 minutes'
     for update of j skip locked
  loop
    v_refund := refund_held_job_payment_full(
      v_job.id, 'wallet', 0.20, 'cliente_excedeu_15min'
    );

    update jobs
       set status = 'cancelled',
           cancel_reason = 'expirado_15min_cliente',
           negotiation_state = 'expirado_cliente',
           turn_owner = null,
           turn_expires_at = null,
           updated_at = now()
     where id = v_job.id;

    if v_job.request_id is not null then
      update service_requests
         set status = 'cancelled', target_provider_id = null, updated_at = now()
       where id = v_job.request_id;
    end if;

    update provider_presence set active_job_id = null where active_job_id = v_job.id;

    insert into notifications(profile_id, type, title, body, data)
    values
      (v_job.client_id, 'refund_completed', 'Pedido cancelado e valor devolvido',
       'Passaram 15 minutos sem confirmação. Devolvemos 80% do valor; 20% ficou na plataforma.',
       jsonb_build_object('job_id', v_job.id, 'refund', v_refund)),
      (v_job.provider_id, 'job_cancelled', 'Pedido cancelado',
       'O cliente não respondeu em 15 minutos. O pedido foi cancelado e o pagamento estornado.',
       jsonb_build_object('job_id', v_job.id, 'refund', v_refund));

    v_canceled15 := v_canceled15 + 1;
  end loop;

  return jsonb_build_object(
    'no_payment_5min', v_canceled5,
    'provider_no_response_10min', v_canceled10,
    'client_delay_15min', v_canceled15
  );
end $$;

-- ===== 6. Turno: limite de contra-propostas também no trigger --------------
create or replace function trg_job_price_proposals_guard()
returns trigger language plpgsql security definer set search_path = public as $$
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

-- ===== 7. Índices para o polling ------------------------------------------
create index if not exists jobs_status_activity_idx
  on jobs(status, coalesce(last_activity_at, updated_at));
create index if not exists job_payments_status_created_idx
  on job_payments(status, created_at);
create index if not exists job_payments_job_status_idx
  on job_payments(job_id, status);

revoke all on function safe_commission_rate(uuid, numeric) from public, anon, authenticated;
revoke all on function debit_operation_commission(uuid, uuid, numeric, text, jsonb) from public, anon, authenticated;
revoke all on function refund_held_job_payment_full(uuid, text, numeric, text) from public, anon, authenticated;
revoke all on function refund_held_job_payment_retention(uuid, text) from public, anon, authenticated;
revoke all on function processing_grace_minutes() from public, anon, authenticated;
revoke all on function expire_processing_payments() from public, anon, authenticated;
revoke all on function expire_requests_by_rules() from public, anon, authenticated;

-- 0278 criou estas funções com execute implícito para public. Triggers não
-- precisam de grant e as duas funções de lectura só devem servir authenticated.
revoke all on function provider_has_active_paid_plan(uuid) from public, anon, authenticated;
revoke all on function provider_can_take_request(uuid, uuid) from public, anon, authenticated;
revoke all on function trg_job_price_proposals_guard() from public, anon, authenticated;
revoke all on function trg_jobs_initial_turn() from public, anon, authenticated;
revoke all on function trg_jobs_price_guard() from public, anon, authenticated;
revoke all on function trg_jobs_touch_activity() from public, anon, authenticated;
revoke all on function trg_request_offers_single_winner() from public, anon, authenticated;
revoke all on function trg_service_requests_accept_guard() from public, anon, authenticated;
grant execute on function provider_has_active_paid_plan(uuid) to authenticated;
grant execute on function provider_can_take_request(uuid, uuid) to authenticated;
