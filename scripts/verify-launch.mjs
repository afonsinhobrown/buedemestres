#!/usr/bin/env node
/**
 * Verificação de lançamento — Bué de Mestres
 *
 * Uso:
 *   node scripts/verify-launch.mjs
 *   LAUNCH_WEB_URL=https://... node scripts/verify-launch.mjs
 *
 * Distingue o que é GO para o piloto do que é dependência para as lojas.
 */

import dotenv from 'dotenv';
import fs from 'node:fs';
import dns from 'node:dns/promises';
import { execSync } from 'node:child_process';
import pg from 'pg';

dotenv.config({ path: '.env.local' });

const webUrl = (process.env.LAUNCH_WEB_URL || 'https://buedemestres.vercel.app').replace(/\/$/, '');

function readSupabaseEnv() {
  for (const file of ['apps/cliente-v2/eas.json', 'apps/cliente/eas.json']) {
    try {
      const json = JSON.parse(fs.readFileSync(file, 'utf8'));
      const env = json.build?.preview?.env;
      if (env?.EXPO_PUBLIC_SUPABASE_URL && env?.EXPO_PUBLIC_SUPABASE_ANON_KEY) {
        return {
          url: env.EXPO_PUBLIC_SUPABASE_URL.replace(/\/$/, ''),
          anon: env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
        };
      }
    } catch {
      // tenta o próximo
    }
  }
  throw new Error('Não encontrei EXPO_PUBLIC_SUPABASE_URL/ANON_KEY nos eas.json.');
}

const supabase = readSupabaseEnv();

const results = [];
function add(kind, area, detail) {
  results.push({ kind, area, detail });
}

/** Lê apenas os NOMES das variáveis de produção no Vercel (nunca os valores). */
function readVercelProductionNames() {
  try {
    const out = execSync('vercel env ls production', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 30000,
    });
    const names = new Set();
    for (const line of out.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Z][A-Z0-9_]+)\s{2,}/);
      if (match) names.add(match[1]);
    }
    return names.size > 0 ? names : null;
  } catch {
    return null;
  }
}

async function httpCheck(path, expected = 200) {
  try {
    const res = await fetch(`${webUrl}${path}`, { redirect: 'follow' });
    return res.status === expected;
  } catch {
    return false;
  }
}

async function supaGet(path) {
  const res = await fetch(`${supabase.url}/rest/v1/${path}`, {
    headers: {
      apikey: supabase.anon,
      Authorization: `Bearer ${supabase.anon}`,
    },
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

async function supaRpc(name, body) {
  const res = await fetch(`${supabase.url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: {
      apikey: supabase.anon,
      Authorization: `Bearer ${supabase.anon}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return res.status;
}

async function main() {
  // ── Web ────────────────────────────────────────────────────────────────
  const pages = [
    ['/', 'Home'],
    ['/entrar', 'Entrar'],
    ['/termos', 'Termos'],
    ['/privacidade', 'Privacidade'],
    ['/resultados?q=mecanico', 'Resultados'],
  ];
  let webOk = 0;
  for (const [path, label] of pages) {
    const ok = await httpCheck(path);
    if (ok) webOk += 1;
    add(ok ? 'ok' : 'fail', `Web ${label}`, ok ? `${webUrl}${path}` : `falhou em ${webUrl}${path}`);
  }

  // ── Catálogo público ───────────────────────────────────────────────────
  const publicChecks = [
    ['categories?select=id&is_active=eq.true&limit=1', 'Categorias activas'],
    ['plans?select=id&is_active=eq.true&limit=1', 'Planos activos'],
    ['service_catalog?select=id&active=eq.true&limit=1', 'Catálogo activo'],
    ['symptoms?select=id&active=eq.true&limit=1', 'Sintomas activos'],
    ['provider_profiles?select=profile_id&is_published=eq.true&limit=1', 'Mestres publicados'],
    ['terms_versions?select=id&is_current=eq.true&limit=1', 'Termos actuais'],
  ];
  for (const [path, label] of publicChecks) {
    const r = await supaGet(path);
    const count = Array.isArray(r.body) ? r.body.length : 0;
    add(r.status === 200 && count > 0 ? 'ok' : 'fail', label, `HTTP ${r.status}, ${count} registo(s)`);
  }

  // ── Dados bloqueados para anon ─────────────────────────────────────────
  const blocked = [
    ['payments?select=id&limit=1', 'payments'],
    ['profiles?select=id&limit=1', 'profiles'],
    ['user_passwords?select=profile_id&limit=1', 'user_passwords'],
    ['service_jobs?select=id&limit=1', 'service_jobs'],
  ];
  for (const [path, label] of blocked) {
    const r = await supaGet(path);
    add(r.status === 401 || r.status === 403 ? 'ok' : 'fail', `Bloqueio anon: ${label}`, `HTTP ${r.status}`);
  }

  const rpc1 = await supaRpc('complete_payment', { p_payment: '00000000-0000-0000-0000-000000000000' });
  const rpc2 = await supaRpc('wallet_apply', {
    p_profile: '00000000-0000-0000-0000-000000000000',
    p_type: 'topup',
    p_amount: 1,
    p_desc: 'teste',
  });
  add(rpc1 === 401 || rpc1 === 403 ? 'ok' : 'fail', 'RPC complete_payment bloqueada', `HTTP ${rpc1}`);
  add(rpc2 === 401 || rpc2 === 403 ? 'ok' : 'fail', 'RPC wallet_apply bloqueada', `HTTP ${rpc2}`);

  // ── Base de dados ──────────────────────────────────────────────────────
  if (!process.env.DATABASE_URL) {
    add('fail', 'Base de dados', 'DATABASE_URL ausente');
  } else {
    const db = new pg.Client({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
    });
    await db.connect();

    const counts = await db.query(`
      select
        (select count(*)::int from categories where is_active) as categories,
        (select count(*)::int from plans where is_active) as plans,
        (select count(*)::int from service_catalog where active) as catalog,
        (select count(*)::int from symptoms where active) as symptoms,
        (select count(*)::int from provider_profiles where is_published) as providers,
        (select count(*)::int from terms_versions where is_current) as terms,
        (select count(*)::int from profiles where is_active) as profiles
    `);
    const c = counts.rows[0];
    add(c.categories > 0 ? 'ok' : 'fail', 'DB categorias', `${c.categories}`);
    add(c.plans > 0 ? 'ok' : 'fail', 'DB planos', `${c.plans}`);
    add(c.catalog > 0 ? 'ok' : 'fail', 'DB catálogo', `${c.catalog}`);
    add(c.symptoms > 0 ? 'ok' : 'fail', 'DB sintomas', `${c.symptoms}`);
    add(c.providers >= 1 ? 'ok' : 'warn', 'DB mestres publicados', `${c.providers} (piloto precisa de pelo menos 1)`);
    add(c.terms > 0 ? 'ok' : 'fail', 'DB termos', `${c.terms}`);
    add(c.profiles >= 2 ? 'ok' : 'warn', 'DB contas activas', `${c.profiles}`);

    const tests = await db.query(`
      select
        (select count(*)::int from profiles where is_active and lower(email) like '%@teste.com') as active_test,
        (select count(*)::int from user_passwords up join profiles p on p.id = up.profile_id where lower(p.email) like '%@teste.com') as test_passwords,
        (select count(*)::int from auth.users where lower(email) like '%@teste.com' and (banned_until is null or banned_until < now())) as unbanned_auth,
        (select count(*)::int from wallets w join profiles p on p.id = w.profile_id where lower(p.email) like '%@teste.com' and (w.balance <> 0 or w.earnings_balance <> 0 or w.platform_debt <> 0)) as nonzero_wallets
    `);
    const t = tests.rows[0];
    add(
      t.active_test === 0 && t.test_passwords === 0 && t.unbanned_auth === 0 && t.nonzero_wallets === 0 ? 'ok' : 'fail',
      'Contas de teste',
      `perfis=${t.active_test}, passwords=${t.test_passwords}, auth=${t.unbanned_auth}, carteiras=${t.nonzero_wallets}`
    );

    const rls = await db.query(`
      select count(*)::int as count
        from pg_tables
       where schemaname='public' and tableowner=current_user and not rowsecurity
    `);
    add(rls.rows[0].count === 0 ? 'ok' : 'fail', 'RLS', `${rls.rows[0].count} tabelas sem RLS`);

    await db.end();
  }

  // ── Configuração de negócio (produção Vercel, com fallback local) ──────
  const vercelEnv = readVercelProductionNames();
  const source = vercelEnv ? 'Vercel produção' : '.env.local';
  const has = (key) => (vercelEnv ? vercelEnv.has(key) : Boolean(process.env[key]));

  const provider = has('PAYSUITE_API_TOKEN')
    ? 'paysuite'
    : (process.env.PAYMENT_PROVIDER || 'manual').toLowerCase();
  add(
    provider === 'manual' || provider === 'paysuite' ? 'ok' : 'warn',
    `Payment provider (${source})`,
    provider
  );
  add(
    has('PAYSUITE_API_TOKEN') ? 'ok' : 'warn',
    `PaySuite token (${source})`,
    has('PAYSUITE_API_TOKEN') ? 'configurado' : 'em falta — pagamentos online indisponíveis'
  );
  add(
    has('PAYSUITE_WEBHOOK_SECRET') ? 'ok' : 'warn',
    `PaySuite webhook (${source})`,
    has('PAYSUITE_WEBHOOK_SECRET') ? 'configurado' : 'em falta'
  );
  add(
    has('RESEND_API_KEY') ? 'ok' : 'warn',
    `Resend (${source})`,
    has('RESEND_API_KEY') ? 'configurado' : 'em falta — emails transaccionais desactivados'
  );
  add(
    has('VAPID_PRIVATE_KEY') ? 'ok' : 'warn',
    `Web Push (${source})`,
    has('VAPID_PRIVATE_KEY') ? 'configurado' : 'em falta'
  );
  add(
    has('NEXT_PUBLIC_SITE_URL') ? 'ok' : 'warn',
    `NEXT_PUBLIC_SITE_URL (${source})`,
    has('NEXT_PUBLIC_SITE_URL') ? 'definido' : 'em falta'
  );

  // O domínio definitivo não foi comprado: existe apenas no plano para a fase
  // das lojas. Não é dependência do piloto, por isso não conta como aviso.
  try {
    const ips = await dns.resolve4('buedemestres.com');
    add('ok', 'Domínio .com', `contratado e a resolver para ${ips.join(', ')}`);
  } catch {
    add(
      'info',
      'Domínio .com',
      'ainda não contratado — previsto no plano apenas para as lojas; piloto usa vercel.app'
    );
  }

  // ── Resultado ──────────────────────────────────────────────────────────
  const fails = results.filter((r) => r.kind === 'fail').length;
  const warns = results.filter((r) => r.kind === 'warn').length;

  console.log('\nBUÉ DE MESTRES — VERIFICAÇÃO DE LANÇAMENTO\n');
  for (const r of results) {
    const icon = r.kind === 'ok' ? '✅' : r.kind === 'warn' ? '⚠️' : r.kind === 'info' ? 'ℹ️' : '❌';
    console.log(`${icon} ${r.area}: ${r.detail}`);
  }

  console.log(`\n${fails === 0 ? '✅ PILOTO: GO' : '❌ PILOTO: NO-GO'} (${fails} bloqueador(es), ${warns} aviso(s))`);
  console.log('ℹ️  LOJAS: fase separada — depende de domínio, PaySuite, Apple/Google, D-U-N-S e assets.\n');

  process.exit(fails === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('Erro na verificação:', error.message);
  process.exit(1);
});
