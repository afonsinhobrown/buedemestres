-- 0263: remover contas de teste e créditos de sandbox antes do lançamento
--
-- Mantém o histórico (jobs/pedidos) mas:
--   * bane o login Supabase Auth das contas @teste.com;
--   * apaga as passwords do auth próprio da web;
--   * zera carteiras e créditos de teste;
--   * despublica os perfis de teste;
--   * remove o email de teste da lista de isenção de saldo mínimo.

create temporary table _test_profiles on commit drop as
select id
  from public.profiles
 where lower(email) like '%@teste.com';

-- Login móvel (Supabase Auth)
update auth.users
   set banned_until = now() + interval '100 years'
 where id in (select id from _test_profiles);

-- Login web (auth próprio)
delete from public.user_passwords
 where profile_id in (select id from _test_profiles);

-- Créditos de sandbox
update public.wallets
   set balance = 0,
       earnings_balance = 0,
       platform_debt = 0,
       updated_at = now()
 where profile_id in (select id from _test_profiles);

update public.service_credits
   set balance = 0,
       updated_at = now()
 where provider_id in (select id from _test_profiles);

-- Perfis de teste deixam de aparecer / receber pedidos
update public.provider_profiles
   set is_published = false,
       is_available = false,
       verification = 'none',
       updated_at = now()
 where profile_id in (select id from _test_profiles);

update public.provider_presence
   set is_online = false,
       active_job_id = null,
       updated_at = now()
 where provider_id in (select id from _test_profiles);

delete from public.push_subscriptions
 where profile_id in (select id from _test_profiles);

delete from public.notifications
 where profile_id in (select id from _test_profiles);

delete from public.favorites
 where client_id in (select id from _test_profiles)
    or provider_id in (select id from _test_profiles);

delete from public.request_offers
 where provider_id in (select id from _test_profiles);

-- Desactivar e retirar o email de teste do perfil
update public.profiles
   set is_active = false,
       email = 'removed+' || id::text || '@invalid.local',
       full_name = 'Conta de teste removida',
       updated_at = now()
 where id in (select id from _test_profiles);

-- Limpar isenção de saldo mínimo
update public.app_settings
   set value = to_jsonb(trim(both ',' from replace(value #>> '{}', 'mestre@teste.com', '')))
 where key = 'master_min_balance_exempt_domains'
   and value::text like '%mestre@teste.com%';
