-- 0313: comissão de 20% retida no payout do mestre (não exige saldo prévio)
--
-- Problema: depois de 0310 (20% sempre), provider_can_take_request passou a
-- exigir saldo >= 20% do total; com todos os mestres com saldo 0, ninguém
-- recebia ofertas (mestres invisíveis na busca).
--
-- Solução: a comissão é retida no momento da libertação do pagamento:
--   * cliente paga 100% via PaySuite (fica na conta da plataforma);
--   * job_payments.provider_payout = valor - comissão (80%);
--   * earnings_balance do mestre recebe o líquido;
--   * platform_revenue regista a comissão retida;
--   * não é debitado nada do saldo de operação por comissão (esse saldo
--     fica só para multas, planos e boosts);
--   * provider_can_take_request deixa de exigir saldo para a comissão.
-- A comissão continua a ser 20% em todos os serviços, aditamentos, cobranças
-- e divisão de disputa.

create or replace function public.provider_can_take_request(p_provider uuid, p_request uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select master_can_operate(p_provider)
$$;

-- ===== 1. Libertação do serviço: líquido para o mestre =======================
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
begin
  select * into v_pay
    from job_payments
   where job_id = p_job and status = 'held'
   for update;

  if not found then return; end if;

  v_total := coalesce(v_pay.amount, 0);
  select coalesce(sum(amount), 0) into v_travel_charges
    from job_charges
   where job_id = p_job and kind = 'travel' and status in ('held','disputed');

  v_base := greatest(round(v_total - v_travel_charges, 2), 0);
  v_rate := safe_commission_rate(v_pay.provider_id, v_pay.commission_rate);
  v_commission := round(v_base * v_rate, 2);
  if v_commission <= 0 and v_base > 0 then v_commission := 0.01; end if;
  if v_commission > v_base then v_commission := v_base; end if;
  v_payout := round(v_base - v_commission, 2);

  insert into wallets(profile_id) values (v_pay.provider_id)
    on conflict (profile_id) do nothing;

  update job_payments
     set status = 'released',
         released_at = now(),
         commission_rate = v_rate,
         commission_amount = v_commission,
         commission_from_wallet = 0,
         provider_payout = v_payout,
         pricing_snapshot = coalesce(pricing_snapshot, '{}'::jsonb) || jsonb_build_object(
           'commission_base', v_base,
           'commission_rate', v_rate,
           'total_released', v_payout
         )
   where id = v_pay.id;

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
      'commission_bucket', 'payout'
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

-- ===== 2. Aditamentos: líquido para o mestre ================================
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
  v_net numeric;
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
    v_commission := round(v_total * v_rate, 2);
    if v_commission <= 0 and v_total > 0 then v_commission := 0.01; end if;
    if v_commission > v_total then v_commission := v_total; end if;
    v_net := round(v_total - v_commission, 2);

    update job_addenda
       set status = 'released',
           released_at = now(),
           commission_rate = v_rate,
           commission_amount = v_commission,
           commission_from_wallet = 0,
           provider_payout = v_net
     where id = v_row.id;

    perform wallet_apply_earnings(
      v_provider, 'job_payout', v_net, 'Aditamento de serviço', null,
      jsonb_build_object(
        'job_id', p_job, 'addendum_id', v_row.id, 'source', 'addendum',
        'total', v_total, 'commission', v_commission,
        'commission_bucket', 'payout'
      )
    );

    if v_commission > 0 then
      insert into platform_revenue(kind, amount, job_id, profile_id, job_addenda_id)
      values ('commission', v_commission, p_job, v_provider, v_row.id);
    end if;

    v_released := v_released + v_net;
  end loop;

  if v_released > 0 then
    update jobs
       set provider_payout_final = coalesce(provider_payout_final, 0) + v_released
     where id = p_job;
  end if;

  return v_released;
end $$;

-- ===== 3. Cobranças (deslocação/reclassificação): líquido para o mestre =====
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
  v_net numeric;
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
    v_commission := round(v_total * v_rate, 2);
    if v_commission <= 0 and v_total > 0 then v_commission := 0.01; end if;
    if v_commission > v_total then v_commission := v_total; end if;
    v_net := round(v_total - v_commission, 2);

    update job_charges
       set status = 'released',
           released_at = now(),
           commission_rate = v_rate,
           commission_amount = v_commission,
           provider_payout = v_net,
           metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
             'commission_from_wallet', 0
           )
     where id = v_row.id;

    perform wallet_apply_earnings(
      v_provider, 'job_payout', v_net,
      case when v_row.kind = 'travel' then 'Taxa de deslocação' else 'Ajuste de serviço' end,
      null,
      jsonb_build_object(
        'job_id', p_job, 'charge_id', v_row.id, 'source', v_row.kind,
        'total', v_total, 'commission', v_commission,
        'commission_bucket', 'payout'
      )
    );

    if v_commission > 0 then
      insert into platform_revenue(kind, amount, job_id, profile_id, job_charge_id)
      values ('commission', v_commission, p_job, v_provider, v_row.id);
    end if;

    v_released := v_released + v_net;
  end loop;

  if v_released > 0 then
    update jobs
       set provider_payout_final = coalesce(provider_payout_final, 0) + v_released
     where id = p_job;
  end if;

  return v_released;
end $$;

-- ===== 4. Disputa com divisão: comissão retida da parte do mestre ===========
create or replace function public.settle_disputed_job_split(
  p_job uuid,
  p_provider_amount numeric,
  p_destination text default 'paysuite'
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pay job_payments;
  v_add numeric := 0;
  v_total numeric;
  v_provider numeric;
  v_refund numeric;
  v_rate numeric := 0;
  v_commission numeric := 0;
  v_net numeric := 0;
  v_refund_id uuid;
  v_job jobs;
begin
  if p_destination not in ('wallet','paysuite') then
    raise exception 'invalid_destination';
  end if;

  select * into v_job from jobs where id = p_job for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'job_not_found'); end if;

  select * into v_pay from job_payments where job_id = p_job for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'payment_not_found'); end if;
  if v_pay.status not in ('held','disputed') then
    return jsonb_build_object('ok', false, 'error', 'payment_not_held', 'status', v_pay.status);
  end if;

  select coalesce(sum(amount), 0) into v_add
    from job_addenda where job_id = p_job and status in ('held','disputed');

  v_total := round(coalesce(v_pay.amount, 0) + v_add, 2);
  v_provider := round(coalesce(p_provider_amount, 0), 2);
  if v_provider <= 0 or v_provider >= v_total then
    return jsonb_build_object('ok', false, 'error', 'invalid_split', 'total', v_total);
  end if;
  v_refund := v_total - v_provider;

  v_rate := safe_commission_rate(v_pay.provider_id, v_pay.commission_rate);
  v_commission := round(v_provider * v_rate, 2);
  if v_commission > v_provider then v_commission := v_provider; end if;
  v_net := round(v_provider - v_commission, 2);

  insert into wallets(profile_id) values (v_pay.provider_id)
    on conflict (profile_id) do nothing;

  if v_commission > 0 then
    insert into platform_revenue(kind, amount, job_id, profile_id)
    values ('commission', v_commission, p_job, v_pay.provider_id);
  end if;

  perform wallet_apply_earnings(
    v_pay.provider_id, 'job_payout', v_net,
    'Disputa resolvida: parte do serviço', null,
    jsonb_build_object('job_id', p_job, 'source', 'dispute_split', 'total', v_total,
                       'commission', v_commission, 'commission_bucket', 'payout')
  );

  insert into job_refunds(job_id, client_id, amount, destination, status, method, msisdn, payment_id, reason)
  values (
    p_job, v_pay.client_id, v_refund, p_destination,
    case when p_destination = 'wallet' then 'completed' else 'pending' end,
    v_pay.method, v_pay.msisdn, v_pay.provider_payment_id, 'estorno_parcial_disputa'
  )
  returning id into v_refund_id;

  if p_destination = 'wallet' then
    insert into wallets(profile_id) values (v_pay.client_id) on conflict (profile_id) do nothing;
    perform wallet_apply(
      v_pay.client_id, 'refund', v_refund, 'Estorno parcial (disputa)', null,
      jsonb_build_object('job_id', p_job, 'refund_id', v_refund_id)
    );
  end if;

  update job_payments
     set status = 'released',
         released_at = now(),
         commission_rate = v_rate,
         commission_amount = v_commission,
         commission_from_wallet = 0,
         provider_payout = v_net,
         pricing_snapshot = coalesce(pricing_snapshot, '{}'::jsonb) || jsonb_build_object(
           'dispute_split', true,
           'split_total', v_total,
           'split_provider', v_provider,
           'split_provider_net', v_net,
           'split_refund', v_refund,
           'split_refund_id', v_refund_id
         )
   where id = v_pay.id;

  update job_addenda set status = 'refunded'
   where job_id = p_job and status in ('held','disputed');

  update jobs
     set status = 'cancelled',
         cancel_reason = coalesce(cancel_reason, 'disputa_dividida'),
         settled_at = coalesce(settled_at, now()),
         provider_payout_final = coalesce(provider_payout_final, 0) + v_net,
         turn_owner = null,
         turn_expires_at = null,
         updated_at = now()
   where id = p_job;

  if v_job.request_id is not null then
    update service_requests set status = 'cancelled', updated_at = now()
     where id = v_job.request_id and status not in ('cancelled','completed');
  end if;

  update provider_presence set active_job_id = null where active_job_id = p_job;

  return jsonb_build_object(
    'ok', true, 'total', v_total, 'provider_amount', v_provider,
    'provider_net', v_net, 'refund_amount', v_refund, 'commission', v_commission,
    'destination', p_destination, 'refund_id', v_refund_id
  );
end $$;

revoke all on function public.settle_disputed_job_split(uuid, numeric, text) from public, anon, authenticated;
revoke execute on function release_job_payment(uuid) from public, anon, authenticated;
revoke execute on function release_job_addenda(uuid) from public, anon, authenticated;
revoke execute on function release_job_charges(uuid) from public, anon, authenticated;
