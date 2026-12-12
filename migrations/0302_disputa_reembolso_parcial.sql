-- 0302 — Disputa com divisão: parte ao mestre, resto devolvido ao cliente.
--
-- Caso típico: o mestre fez a deslocação/diagnóstico mas não fez o serviço.
-- A equipa decide quanto o mestre recebe (ex.: deslocação) e o resto volta ao
-- cliente (PaySuite por defeito; se o estorno falhar, vai para a carteira).
--
-- Comissão: só sobre a parte do mestre (e zero no período sem taxas).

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
  v_debited numeric := 0;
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
    -- 0 = reembolso total; total = libertação total. Usar as acções próprias.
    return jsonb_build_object('ok', false, 'error', 'invalid_split', 'total', v_total);
  end if;
  v_refund := v_total - v_provider;

  -- Parte do mestre (com comissão, excepto no período sem taxas).
  if not master_fees_waived() then
    v_rate := safe_commission_rate(v_pay.provider_id, v_pay.commission_rate);
    v_commission := round(v_provider * v_rate, 2);
    if v_commission > v_provider then v_commission := v_provider; end if;
  end if;

  insert into wallets(profile_id) values (v_pay.provider_id)
    on conflict (profile_id) do nothing;

  if v_commission > 0 then
    v_debited := debit_operation_commission(
      v_pay.provider_id, p_job, v_commission,
      'Comissão da plataforma (disputa com divisão)',
      jsonb_build_object('source', 'dispute_split', 'commission_base', v_provider, 'commission_rate', v_rate)
    );
    insert into platform_revenue(kind, amount, job_id, profile_id)
    values ('commission', v_commission, p_job, v_pay.provider_id);
  end if;

  perform wallet_apply_earnings(
    v_pay.provider_id, 'job_payout', v_provider,
    'Disputa resolvida: parte do serviço', null,
    jsonb_build_object('job_id', p_job, 'source', 'dispute_split', 'total', v_total,
                       'commission', v_commission, 'commission_bucket', 'operation')
  );

  -- Resto devolvido ao cliente.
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
         commission_from_wallet = v_debited,
         provider_payout = v_provider,
         pricing_snapshot = coalesce(pricing_snapshot, '{}'::jsonb) || jsonb_build_object(
           'dispute_split', true,
           'split_total', v_total,
           'split_provider', v_provider,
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
         provider_payout_final = coalesce(provider_payout_final, 0) + v_provider,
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
    'refund_amount', v_refund, 'commission', v_commission,
    'destination', p_destination, 'refund_id', v_refund_id
  );
end $$;

revoke all on function public.settle_disputed_job_split(uuid, numeric, text) from public, anon, authenticated;
