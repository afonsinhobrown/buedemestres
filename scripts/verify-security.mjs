#!/usr/bin/env node
/**
 * Verificação de segurança antes do lançamento.
 *
 * Uso:
 *   node scripts/verify-security.mjs
 *
 * Requer DATABASE_URL em .env.local.
 */

import dotenv from 'dotenv';
import pg from 'pg';

dotenv.config({ path: '.env.local' });

if (!process.env.DATABASE_URL) {
  console.error('❌ DATABASE_URL não definida em .env.local');
  process.exit(1);
}

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

const checks = [];

function add(name, ok, detail) {
  checks.push({ name, ok, detail });
}

async function main() {
  await client.connect();

  const rls = await client.query(`
    select count(*)::int as count
      from pg_tables
     where schemaname = 'public'
       and tableowner = current_user
       and not rowsecurity
  `);
  add('Tabelas da aplicação sem RLS', rls.rows[0].count === 0, `${rls.rows[0].count} tabelas`);

  const anonDml = await client.query(`
    select count(*)::int as count
      from information_schema.role_table_grants g
      join pg_tables t
        on t.schemaname = g.table_schema and t.tablename = g.table_name
     where g.grantee = 'anon'
       and g.table_schema = 'public'
       and g.privilege_type <> 'SELECT'
       and t.tableowner = current_user
  `);
  add('Anon com privilégios de escrita', anonDml.rows[0].count === 0, `${anonDml.rows[0].count} grants`);

  const anonSensitive = await client.query(`
    select count(*)::int as count
      from information_schema.role_table_grants
     where grantee = 'anon'
       and table_schema = 'public'
       and table_name in (
         'payments', 'wallets', 'wallet_transactions', 'user_passwords',
         'staff_profiles', 'profiles', 'jobs', 'service_requests', 'job_payments'
       )
  `);
  add('Anon com acesso a tabelas sensíveis', anonSensitive.rows[0].count === 0, `${anonSensitive.rows[0].count} grants`);

  // resolve_login_email é a única excepção: é read-only e devolve o e-mail
  // canónico para um identificador exacto, para as apps aceitarem nome curto.
  const anonFns = await client.query(`
    select count(*)::int as count
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and pg_get_userbyid(p.proowner) = current_user
       and p.prosecdef
       and has_function_privilege('anon', p.oid, 'execute')
        and p.proname <> 'resolve_login_email'
  `);
  add('Anon a executar funções SECURITY DEFINER', anonFns.rows[0].count === 0, `${anonFns.rows[0].count} funções`);

  const moneyFns = await client.query(`
    select p.proname,
           has_function_privilege('anon', p.oid, 'execute') as anon,
           has_function_privilege('authenticated', p.oid, 'execute') as auth
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('complete_payment', 'wallet_apply', 'purchase_boost', 'hold_job_payment')
  `);
  add(
    'Funções de dinheiro expostas',
    moneyFns.rows.every((row) => !row.anon && !row.auth),
    moneyFns.rows.map((row) => `${row.proname}: anon=${row.anon} auth=${row.auth}`).join(', ') || 'nenhuma encontrada'
  );

  const testAccounts = await client.query(`
    select
      (select count(*)::int from profiles where is_active and lower(email) like '%@teste.com') as active_test,
      (select count(*)::int from user_passwords up join profiles p on p.id = up.profile_id where lower(p.email) like '%@teste.com') as test_passwords,
      (select count(*)::int from auth.users where lower(email) like '%@teste.com' and (banned_until is null or banned_until < now())) as unbanned_auth,
      (select count(*)::int from wallets w join profiles p on p.id = w.profile_id where lower(p.email) like '%@teste.com' and (w.balance <> 0 or w.earnings_balance <> 0 or w.platform_debt <> 0)) as nonzero_wallets
  `);
  const t = testAccounts.rows[0];
  add(
    'Contas de teste ativas / com saldo',
    t.active_test === 0 && t.test_passwords === 0 && t.unbanned_auth === 0 && t.nonzero_wallets === 0,
    `perfis=${t.active_test}, passwords=${t.test_passwords}, auth=${t.unbanned_auth}, carteiras=${t.nonzero_wallets}`
  );

  const loginAttempts = await client.query(`
    select
      (select count(*)::int from information_schema.role_table_grants
        where grantee in ('anon', 'authenticated') and table_schema = 'public'
          and table_name = 'login_attempts') as grants,
      (select count(*)::int from pg_tables
        where schemaname = 'public' and tablename = 'login_attempts' and rowsecurity) as rls
  `);
  add(
    'Tabela login_attempts protegida',
    loginAttempts.rows[0].grants === 0 && loginAttempts.rows[0].rls === 1,
    `grants=${loginAttempts.rows[0].grants}, rls=${loginAttempts.rows[0].rls}`
  );

  const views = await client.query(`
    select c.relname,
           coalesce(array_to_string(c.reloptions, ','), '') as options
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'v'
       and c.relname in ('service_jobs', 'v_job_addenda_extra', 'v_job_payments_service')
     order by c.relname
  `);
  add(
    'Views antigas com security_invoker',
    views.rows.length === 3 && views.rows.every((row) => row.options.includes('security_invoker=true')),
    views.rows.map((row) => `${row.relname}: ${row.options || 'sem opções'}`).join(', ')
  );

  console.log('\nVerificação de segurança — Bué de Mestres\n');
  let failed = 0;
  for (const check of checks) {
    const icon = check.ok ? '✅' : '❌';
    console.log(`${icon} ${check.name}: ${check.detail}`);
    if (!check.ok) failed += 1;
  }

  console.log(`\n${failed === 0 ? '✅ Tudo OK' : `❌ ${failed} verificação(ões) falharam`}`);
  await client.end();
  process.exit(failed === 0 ? 0 : 1);
}

main().catch(async (error) => {
  console.error('Erro na verificação:', error.message);
  await client.end().catch(() => {});
  process.exit(1);
});
