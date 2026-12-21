-- 0311: reduzir taxas PaySuite nos saques
--
-- 1) "Sacar tudo": RPC única que pede o saque de todos os ganhos disponíveis
--    (earnings_balance) num único pedido.
-- 2) Lotes diários: o worker agrupa os pedidos pendentes do mesmo mestre num
--    único payout PaySuite (tabela payout_batches, já existente desde 0255).
--    A hora local (Africa/Maputo) do lote diário fica em app_settings.payout_batch_hour.

insert into app_settings(key, value, updated_at)
values ('payout_batch_hour', '18'::jsonb, now())
on conflict (key) do update set value = excluded.value, updated_at = now();

create or replace function public.request_wallet_payout()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_wallet wallets;
  v_acc provider_payout_accounts;
  v_amount numeric;
  v_payout_id uuid;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  if not exists (select 1 from provider_profiles where profile_id = v_uid) then
    raise exception 'not_allowed';
  end if;

  select * into v_wallet from wallets where profile_id = v_uid for update;
  if not found or coalesce(v_wallet.earnings_balance, 0) <= 0 then
    raise exception 'no_earnings';
  end if;
  v_amount := round(v_wallet.earnings_balance, 2);

  select * into v_acc from provider_payout_accounts where profile_id = v_uid;
  if not found then raise exception 'payout_account_missing'; end if;

  insert into payouts(
    provider_id, amount, method, msisdn, status,
    account_name, bank_name, account_number
  ) values (
    v_uid, v_amount, v_acc.method, v_acc.msisdn, 'pending',
    v_acc.account_name, v_acc.bank_name, v_acc.account_number
  ) returning id into v_payout_id;

  perform wallet_apply_earnings(
    v_uid, 'withdrawal', -v_amount,
    'Pedido de saque dos ganhos disponíveis', null,
    jsonb_build_object('payout_id', v_payout_id, 'all_earnings', true)
  );

  return v_payout_id;
end $$;

revoke execute on function public.request_wallet_payout() from public, anon;
grant execute on function public.request_wallet_payout() to authenticated;
