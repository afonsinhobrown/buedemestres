-- 0303 — Regra dos 15 minutos só quando o mestre já chegou.
--
-- Antes: qualquer serviço pago em "a caminho", "chegou" ou "à espera de
-- confirmação" sem alterações durante 15 min era cancelado (80% ao cliente,
-- 20% à plataforma, nada ao mestre) — mesmo com o mestre no trânsito ou com o
-- trabalho feito à espera de confirmação (que tem prazo de 24 h).
-- Agora: só no estado 'arrived' (cliente ausente) e a deslocação sai dos 20%
-- retidos para os ganhos do mestre.

-- Também: refund_held_job_payment_full gravava texto em job_payments.status
-- (enum escrow_status) e rebentava sempre. Por isso as regras dos 10 e dos
-- 15 min nunca correram e, havendo um serviço nesse estado, o
-- /api/payments/status falhava para toda a gente.

create or replace function public.refund_held_job_payment_full(p_job uuid, p_destination text DEFAULT 'wallet'::text, p_retain_pct numeric DEFAULT 0, p_reason text DEFAULT 'estorno'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
     set status = (case when v_retained > 0 then 'partially_refunded' else 'refunded' end)::escrow_status,
         refunded_at = now()
   where id = v_pay.id;

  update job_addenda
     set status = 'refunded'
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
end $function$;

create or replace function public.expire_requests_by_rules()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_job jobs;
  v_pay job_payments;
  v_pct numeric;
  v_fine numeric;
  v_refund jsonb;
  v_canceled5 int := 0;
  v_canceled10 int := 0;
  v_canceled15 int := 0;
  v_travel numeric;
  v_share numeric;
  v_retained numeric;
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
    -- Período grátis / taxa zero: sem multa (antes cobrava 0,01).
    if v_pct < 0 then v_pct := 0; end if;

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
       case when v_fine > 0
         then 'Não respondeste em 10 minutos após o pagamento. Foi-te debitada a percentagem da plataforma.'
         else 'Não respondeste em 10 minutos após o pagamento. O pedido foi cancelado e o cliente reembolsado.' end,
       jsonb_build_object('job_id', v_job.id, 'debited', v_fine, 'percent', v_pct));

    v_canceled10 := v_canceled10 + 1;
  end loop;

  -- (c) Mestre chegou e o cliente não aparece em 15 min: devolver 80%,
  --     reter 20%; da parte retida, a deslocação vai para o mestre.
  --     (0303) Só no estado 'arrived'. "A caminho" é tratado pela regra das
  --     2 h (disputa) e "à espera de confirmação" pelo prazo de 24 h
  --     (libertação ao mestre).
  for v_job in
    select j.* from jobs j
      join job_payments p on p.job_id = j.id and p.status = 'held'
     where j.status = 'arrived'
       and coalesce(j.updated_at, p.held_at) < now() - interval '15 minutes'
     for update of j skip locked
  loop
    select * into v_pay from job_payments where job_id = v_job.id and status = 'held';
    v_travel := coalesce(
      nullif(v_pay.pricing_snapshot ->> 'travel_amount', '')::numeric,
      v_job.travel_fee, 0
    );

    v_refund := refund_held_job_payment_full(
      v_job.id, 'wallet', 0.20, 'cliente_ausente_15min'
    );

    -- Deslocação ao mestre, paga a partir da parte retida.
    v_retained := coalesce((v_refund ->> 'retained_amount')::numeric, 0);
    v_share := round(least(greatest(v_travel, 0), v_retained), 2);
    if v_share > 0 then
      update platform_revenue
         set amount = amount - v_share
       where job_id = v_job.id and kind = 'client_delay_retention';
      delete from platform_revenue
       where job_id = v_job.id and kind = 'client_delay_retention' and amount <= 0;

      insert into wallets(profile_id) values (v_job.provider_id)
        on conflict (profile_id) do nothing;
      perform wallet_apply_earnings(
        v_job.provider_id, 'job_payout', v_share,
        'Deslocação: cliente ausente', null,
        jsonb_build_object('job_id', v_job.id, 'source', 'client_no_show_travel')
      );
      update job_payments
         set provider_payout = v_share,
             pricing_snapshot = coalesce(pricing_snapshot, '{}'::jsonb)
               || jsonb_build_object('no_show_travel_paid', v_share)
       where id = v_pay.id;
    end if;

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
       'O mestre chegou e esperou 15 minutos sem te encontrar. Devolvemos 80% do valor; 20% cobre a deslocação.',
       jsonb_build_object('job_id', v_job.id, 'refund', v_refund)),
      (v_job.provider_id, 'job_cancelled', 'Pedido cancelado',
       case when v_share > 0
         then 'O cliente não apareceu em 15 minutos. Recebeste MT ' || v_share || ' pela deslocação.'
         else 'O cliente não apareceu em 15 minutos. O pedido foi cancelado.' end,
       jsonb_build_object('job_id', v_job.id, 'refund', v_refund, 'travel_paid', v_share));

    v_canceled15 := v_canceled15 + 1;
  end loop;

  return jsonb_build_object(
    'no_payment_5min', v_canceled5,
    'provider_no_response_10min', v_canceled10,
    'client_no_show_15min', v_canceled15
  );
end $function$;
