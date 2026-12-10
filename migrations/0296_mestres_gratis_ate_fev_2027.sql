-- 0296: mestres usam a plataforma de graça até 28 Fev 2027 (inclusive).
-- Enquanto `master_fees_free_until` estiver no futuro:
--  * comissão da plataforma = 0 (serviço, aditamentos e cobranças à parte);
--  * nada é debitado do saldo de operação e não se cria dívida;
--  * saldo zero / saldo mínimo / dívida antiga não bloqueiam pedidos;
--  * não é preciso plano pago para cobrar acima do orçamento.
-- Multas por mau comportamento continuam a existir (não são taxas de uso).
-- Depois da data, tudo volta automaticamente às regras normais (20% / 10% trial).

insert into app_settings(key, value)
values ('master_fees_free_until', to_jsonb('2027-03-01T00:00:00+02:00'::text))
on conflict (key) do update set value = excluded.value, updated_at = now();

create or replace function master_fees_waived()
returns boolean language sql stable security definer set search_path = public as $$
  select now() < coalesce(
    nullif(app_setting_text('master_fees_free_until', ''), '')::timestamptz,
    '-infinity'::timestamptz
  )
$$;

-- ===== 1. Taxas a zero durante o período grátis ----------------------------
create or replace function commission_rate_for_provider(p_provider uuid)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare
  v_active boolean;
  v_services int;
  v_rate numeric;
begin
  if master_fees_waived() then return 0; end if;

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

create or replace function safe_commission_rate(
  p_provider uuid, p_stored numeric default null
)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare v_rate numeric;
begin
  if master_fees_waived() then return 0; end if;
  v_rate := coalesce(p_stored, commission_rate_for_provider(p_provider));
  if v_rate is null or v_rate <= 0 or v_rate > 1 then
    v_rate := commission_rate_for_provider(p_provider);
  end if;
  if v_rate is null or v_rate <= 0 or v_rate > 1 then
    v_rate := 0.20;
  end if;
  return v_rate;
end $$;

-- ===== 2. Saldo não bloqueia durante o período grátis ----------------------
create or replace function master_can_operate(p_provider uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = p_provider and p.is_active)
     and (
       public.master_fees_waived()
       or (
         coalesce((select balance from public.wallets where profile_id = p_provider), 0) > 0
         and coalesce((select platform_debt from public.wallets where profile_id = p_provider), 0) <= 0
         and (
           not app_setting_bool('master_min_balance_enforced', true)
           or coalesce((select balance from public.wallets where profile_id = p_provider), 0)
              >= coalesce(master_min_balance(), 0)
         )
       )
     )
$$;

create or replace function provider_has_active_paid_plan(p_provider uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.master_fees_waived() or exists (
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

-- ===== 3. Libertação sem comissão durante o período grátis -----------------
-- (cópia de 0279 com a comissão posta a zero quando master_fees_waived())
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
  if master_fees_waived() then v_rate := 0; v_commission := 0; end if;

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
    if master_fees_waived() then v_rate := 0; v_commission := 0; end if;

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
    if master_fees_waived() then v_rate := 0; v_commission := 0; end if;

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

revoke all on function master_fees_waived() from public, anon;
grant execute on function master_fees_waived() to authenticated;
revoke all on function commission_rate_for_provider(uuid) from public, anon, authenticated;
revoke all on function safe_commission_rate(uuid, numeric) from public, anon, authenticated;
revoke all on function provider_has_active_paid_plan(uuid) from public, anon, authenticated;
grant execute on function provider_has_active_paid_plan(uuid) to authenticated;
