// Simulação ponta a ponta do fluxo de pedidos, numa transacção desfeita no fim.
// Corre como o cliente/mestre (role authenticated + JWT, como as apps) e como
// o servidor (rotas da API). Nada fica gravado.
// Uso: pnpm flow:simulate   (opcional: 2.º argumento = migration .sql a testar antes de aplicar)
import pg from 'pg'; import dotenv from 'dotenv';
dotenv.config({ path: process.argv[2], quiet: true });
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();

const CLIENT = '064acdf5-d0d5-4dcf-b737-043509b62352';
const PROV = '7bd56597-ab48-451e-8c79-f08dbd84eb78';
const results = [];
let sp = 0;
const q = async (s, p) => (await c.query(s, p)).rows;
const one = async (s, p) => (await q(s, p))[0];

async function as(uid, sql, params) {
  await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: uid, role: 'authenticated' })]);
  await c.query(`set local role authenticated`);
  // Em erro, o rollback do savepoint desfaz o SET LOCAL ROLE.
  const rows = (await c.query(sql, params)).rows;
  await c.query(`reset role`); await c.query(`select set_config('request.jwt.claims', '', true)`);
  return rows;
}
async function step(name, fn, expectError) {
  const s = `sp${++sp}`;
  await c.query(`savepoint ${s}`);
  try {
    const info = await fn();
    if (expectError) { results.push(['❌', name, 'devia falhar com ' + expectError + ' mas passou']); }
    else results.push(['✅', name, info ?? '']);
    await c.query(`release savepoint ${s}`);
    return info;
  } catch (e) {
    await c.query(`rollback to savepoint ${s}`);
    if (expectError && String(e.message).includes(expectError)) results.push(['✅', name, 'bloqueado: ' + expectError]);
    else results.push(['❌', name, e.message]);
    return null;
  }
}
const wallet = async (id) => one(`select balance::float bal, earnings_balance::float ganhos, platform_debt::float divida from wallets where profile_id=$1`, [id]);

await c.query('begin');
if (process.argv[3]) await c.query((await import('fs')).readFileSync(process.argv[3], 'utf8'));
// ---------- Preparação (como admin) ----------
const cat = await one(`select s.id, s.category_id, s.name, s.fixed_labor_amount::float preco from service_catalog s where s.active and s.pricing_mode='fixed' and coalesce(s.fulfillment_mode,'on_site')='on_site' and s.fixed_labor_amount > 0 order by s.fixed_labor_amount limit 1`);
const catHora = await one(`select id, category_id, name from service_catalog where active and pricing_mode='hourly' limit 1`);
const LNG = 32.5892, LAT = -25.9655; // Maputo
async function prepararMestre() {
  await q(`insert into provider_presence(provider_id) values ($1) on conflict do nothing`, [PROV]);
  await q(`update provider_presence set is_online=true, active_job_id=null, updated_at=now(), location=st_setsrid(st_makepoint($2,$3),4326)::geography, categories = array(select distinct unnest(coalesce(categories,'{}'::int[]) || array[$4::int, $5::int])) where provider_id=$1`, [PROV, LNG + 0.01, LAT, cat.category_id, catHora?.category_id ?? cat.category_id]);
  // Cadastro completo (só dentro da simulação): dados, serviços e documento.
  // SIM_CADASTRO_INCOMPLETO=1 testa o mestre tal como está (período grátis).
  if (!process.env.SIM_CADASTRO_INCOMPLETO) await q(`update provider_profiles set personal_data_at=coalesce(personal_data_at,now()), services_confirmed_at=coalesce(services_confirmed_at,now()) where profile_id=$1`, [PROV]);
  if (!process.env.SIM_CADASTRO_INCOMPLETO) await q(`insert into verification_documents(provider_id, doc_type, front_path, selfie_path, status) select $1,'bi','sim/frente.jpg','sim/selfie.jpg','approved' where not exists (select 1 from verification_documents where provider_id=$1)`, [PROV]);
  await q(`insert into provider_categories(provider_id, category_id) select $1, x from unnest(array[$2::int,$3::int]) x on conflict do nothing`, [PROV, cat.category_id, catHora?.category_id ?? cat.category_id]);
  await q(`insert into provider_services(provider_id, category_id, title, is_active) select $1, x, 'sim', true from unnest(array[$2::int,$3::int]) x where not exists (select 1 from provider_services where provider_id=$1 and category_id=x)`, [PROV, cat.category_id, catHora?.category_id ?? cat.category_id]);
  await q(`update service_requests set status='cancelled' where client_id=$1 and status not in ('cancelled','completed')`, [CLIENT]);
  await q(`update jobs set status='cancelled' where (client_id=$1 or provider_id=$2) and status not in ('cancelled','completed')`, [CLIENT, PROV]);
}
results.push(['ℹ️', 'Serviço usado', `${cat.name} (MT ${cat.preco}) categoria ${cat.category_id}`]);

// Fluxo base: pedido -> oferta -> aceite -> proposta. Devolve {req, job}.
async function pedidoAteProposta(tag, proposta, extra = {}) {
  await prepararMestre();
  const req = await step(`${tag}: cliente cria pedido`, async () => {
    const r = (await as(CLIENT, `insert into service_requests(client_id,title,category_id,description,mode,urgency,urgency_chosen,location,search_radius_m,catalog_id,hours)
      values ($1,'Simulação',$2,'teste',$3,'today',false,st_setsrid(st_makepoint($4,$5),4326)::geography,5000,$6,$7) returning id, service_amount::float, fulfillment_mode, status`,
      [CLIENT, extra.categoria ?? cat.category_id, 'on_demand', LNG, LAT, extra.catalogo ?? cat.id, extra.horas ?? null]))[0];
    return r;
  });
  if (!req) return {};
  await step(`${tag}: valor e deslocação calculados no servidor`, async () => {
    const d = await one(`select round((st_distance(r.location, p.location)/1000)::numeric,2)::float km, calculate_travel_fee($1)::float desloc from service_requests r, provider_presence p where r.id=$1 and p.provider_id=$2`, [req.id, PROV]);
    return `serviço=${req.service_amount}; mestre a ${d.km} km; deslocação=${d.desloc}`;
  });
  const offer = await step(`${tag}: sistema envia oferta ao mestre`, async () => {
    await q(`select dispatch_offers_for_request($1)`, [req.id]);
    const o = await one(`select id, status, expires_at - now() ttl from request_offers where request_id=$1 and provider_id=$2`, [req.id, PROV]);
    if (!o) throw new Error('mestre não recebeu oferta (nearby_providers não o encontrou)');
    return o;
  });
  if (!offer) return { req };
  const job = await step(`${tag}: mestre aceita`, async () => {
    const r = await as(PROV, `select accept_offer($1) id`, [offer.id]);
    return { id: r[0].id };
  }, extra.erroAceite);
  if (!job) return { req };
  if (proposta) {
    await step(`${tag}: mestre propõe MT ${proposta}`, async () => {
      await as(PROV, `insert into job_price_proposals(job_id, proposed_by, amount, description, status) values ($1,$2,$3,'{"lines":[]}','pending')`, [job.id, PROV, proposta]);
      const t = await one(`select compute_service_total($1) t`, [req.id]);
      return `total a cobrar=${t.t.total_amount} (serviço ${t.t.service_amount}, desloc ${t.t.travel_amount})`;
    });
  }
  return { req, job };
}
// Emula /api/payments/charge + confirmação PaySuite (job-payment.ts).
async function pagar(tag, req, job, diagnostico = false) {
  return step(`${tag}: cliente paga${diagnostico ? ' só diagnóstico' : ''} (fica retido)`, async () => {
    if (diagnostico) await q(`update service_requests set diagnostic_only=true where id=$1`, [req.id]);
    const t = (await one(`select compute_service_total($1) t`, [req.id])).t;
    const total = Number(t.total_amount);
    await q(`update jobs set agreed_amount=$2::numeric, price_proposed=$2::numeric, turn_owner='client', negotiation_state='pagamento_em_curso', last_activity_at=now(), travel_fee=$3::numeric, updated_at=now() where id=$1`, [job.id, total, Number(t.travel_amount || 0)]);
    await q(`insert into job_payments(job_id, client_id, provider_id, amount, commission_rate, commission_amount, provider_payout, method, status, provider_ref, pricing_snapshot)
             values ($1::uuid,$2::uuid,$3::uuid,$4::numeric,0,0,$4::numeric,'mpesa','pending_payment',$6::text, jsonb_build_object('travel_amount',$5::numeric))`, [job.id, CLIENT, PROV, total, Number(t.travel_amount || 0), 'SIM-' + job.id]);
    await q(`update job_payments set status='held', held_at=now() where job_id=$1 and status='pending_payment'`, [job.id]);
    await q(`update jobs set status='price_agreed', negotiation_state='acordado', turn_owner=null, turn_expires_at=null, updated_at=now() where id=$1 and status in ('accepted','price_proposed','puxado','price_agreed')`, [job.id]);
    await q(`update service_requests set status='accepted', budget_max=$2::numeric where id=$1`, [req.id, total]);
    const j = await one(`select status from jobs where id=$1`, [job.id]);
    return `MT ${total} retido; job=${j.status}`;
  });
}
const mover = (tag, job, st, expect) => step(`${tag}: mestre → ${st}`, async () => {
  const r = await as(PROV, `update jobs set status=$2::job_status, updated_at=now() where id=$1 returning status`, [job.id, st]);
  if (!r.length) throw new Error('RLS: update não afectou linhas');
  return r[0].status;
}, expect);

// ================= 1. FLUXO NORMAL =================
const T = '1 Normal';
const w0p = await wallet(PROV);
const { req, job } = await pedidoAteProposta(T, cat.preco + 200);
if (job) {
  await mover(T + ' (sem pagar)', job, 'en_route', 'payment_required');
  await pagar(T, req, job);
  for (const st of ['en_route', 'arrived', 'in_service', 'awaiting_confirmation']) await mover(T, job, st);
  await step(`${T}: prazo de confirmação`, async () => {
    const j = await one(`select confirm_deadline - now() prazo from jobs where id=$1`, [job.id]);
    return `confirm_deadline em ${j.prazo?.hours ?? '?'}h`;
  });
  await step(`${T}: regras de prazo não mexem num serviço normal`, async () => {
    const r = await one(`select expire_requests_by_rules() r`); const j = await one(`select status from jobs where id=$1`, [job.id]);
    if (j.status !== 'awaiting_confirmation') throw new Error('estado mudou para ' + j.status); return JSON.stringify(r.r);
  });
  await step(`${T}: cliente confirma → dinheiro libertado (settle_job)`, async () => {
    await q(`select settle_job($1)`, [job.id]);
    const p = await one(`select status, provider_payout::float payout, commission_amount::float com from job_payments where job_id=$1`, [job.id]);
    const w = await wallet(PROV);
    return `pagamento=${p.status}; ganhos do mestre ${w0p.ganhos}→${w.ganhos} (+${(w.ganhos - w0p.ganhos).toFixed(2)}); saldo operação ${w0p.bal}→${w.bal}; comissão=${p.com}`;
  });
  await step(`${T}: pedido e job concluídos, mestre livre`, async () => {
    const r = await one(`select j.status js, r.status rs, (select active_job_id from provider_presence where provider_id=$2) ativo from jobs j join service_requests r on r.id=j.request_id where j.id=$1`, [job.id, PROV]);
    if (r.js !== 'completed' || r.rs !== 'completed' || r.ativo) throw new Error(JSON.stringify(r)); return 'ok';
  });
  await step(`${T}: cliente avalia`, async () => {
    await as(CLIENT, `insert into reviews(job_id, client_id, provider_id, rating, comment) values ($1,$2,$3,5,'sim')`, [job.id, CLIENT, PROV]);
    return 'review gravada';
  });
  await step(`${T}: mestre pede saque`, async () => {
    const acc = await one(`select count(*)::int n from provider_payout_accounts where profile_id=$1`, [PROV]);
    const r = await as(PROV, `select request_job_payout($1) r`, [job.id]);
    const p = await one(`select status, amount::float from payouts where job_id=$1 order by created_at desc limit 1`, [job.id]).catch(() => null);
    return `contas de saque=${acc.n}; resultado=${JSON.stringify(r[0].r)}; payout=${JSON.stringify(p)}`;
  });
}

// ================= 2. FIM DO PERÍODO GRÁTIS (simulado: 1 Mar 2027) =================
const T2 = '2 Após grátis';
await q(`update app_settings set value='"2026-01-01T00:00:00+02:00"'::jsonb where key='master_fees_free_until'`);
await step(`${T2}: mestre com saldo ${(await wallet(PROV)).bal} pode operar?`, async () => {
  const r = await one(`select master_can_operate($1) ok, master_min_balance()::float minimo`, [PROV]); return JSON.stringify(r);
});
{
  await q(`update wallets set balance = 1000 where profile_id=$1`, [PROV]);
  const w1 = await wallet(PROV);
  // Depois de Fev 2027 o cadastro volta a ser obrigatório para aceitar.
  const { req: r2, job: j2 } = await pedidoAteProposta(T2, cat.preco + 200, process.env.SIM_CADASTRO_INCOMPLETO ? { erroAceite: 'registration_incomplete' } : {});
  if (j2) {
    await pagar(T2, r2, j2);
    for (const st of ['en_route', 'arrived', 'in_service', 'awaiting_confirmation']) await mover(T2, j2, st);
    await step(`${T2}: libertação cobra comissão do saldo de operação`, async () => {
      await q(`select settle_job($1)`, [j2.id]);
      const p = await one(`select amount::float total, provider_payout::float payout, commission_amount::float com, commission_rate::float taxa from job_payments where job_id=$1`, [j2.id]);
      const w = await wallet(PROV);
      return `total ${p.total}; ganhos +${(w.ganhos - w1.ganhos).toFixed(2)}; saldo ${w1.bal}→${w.bal} (comissão ${p.com} = ${(p.taxa * 100).toFixed(0)}%)`;
    });
  }
  await q(`update wallets set balance = 5 where profile_id=$1`, [PROV]);
  await step(`${T2}: mestre com saldo MT 5 não recebe pedidos`, async () => {
    const r = await one(`select master_can_operate($1) ok`, [PROV]); if (r.ok) throw new Error('devia estar bloqueado'); return 'bloqueado (saldo abaixo do mínimo)';
  });
}
await q(`update app_settings set value='"2027-03-01T00:00:00+02:00"'::jsonb where key='master_fees_free_until'`);
await q(`update wallets set balance = 9.90 where profile_id=$1`, [PROV]);

// ================= 3. DESVIOS =================
{
  const T3 = '3a Cliente cancela antes de pagar';
  const { job: j } = await pedidoAteProposta(T3, cat.preco);
  if (j) await step(`${T3} (recusa a proposta, como a app)`, async () => {
    await as(CLIENT, `update jobs set status='cancelled', cancel_reason='rejeitado_cliente', updated_at=now() where id=$1`, [j.id]);
    await as(CLIENT, `select close_negotiation($1)`, [j.id]);
    const s = await one(`select j.status js, r.status rs, (select active_job_id from provider_presence where provider_id=$2) ativo from jobs j join service_requests r on r.id=j.request_id where j.id=$1`, [j.id, PROV]);
    if (s.js !== 'cancelled' || s.ativo) throw new Error(JSON.stringify(s)); return `job=${s.js}, pedido=${s.rs}, mestre livre`;
  });
}
{
  const T3 = '3b Mestre desiste antes de chegar';
  const { req: r, job: j } = await pedidoAteProposta(T3, cat.preco);
  if (j) {
    await pagar(T3, r, j); await mover(T3, j, 'en_route');
    await step(`${T3}: reembolso total`, async () => {
      const x = await one(`select provider_withdraw_job($1,$2,'avaria fora da minha área') r`, [PROV, j.id]);
      const f = await one(`select amount::float, destination, status from job_refunds where job_id=$1 order by created_at desc limit 1`, [j.id]);
      return `${JSON.stringify(x.r)}; reembolso ${JSON.stringify(f)}`;
    });
  }
}
{
  const T3 = '3c Mestre desiste após diagnóstico → divisão';
  const { req: r, job: j } = await pedidoAteProposta(T3, cat.preco + 500);
  if (j) {
    await pagar(T3, r, j); await mover(T3, j, 'en_route'); await mover(T3, j, 'arrived');
    await step(`${T3}: fica em disputa`, async () => { const x = await one(`select provider_withdraw_job($1,$2,'motor, não é a minha área') r`, [PROV, j.id]); return JSON.stringify(x.r); });
    await step(`${T3}: equipa divide (MT 300 ao mestre)`, async () => { const x = await one(`select settle_disputed_job_split($1, 300, 'paysuite') r`, [j.id]); return JSON.stringify(x.r); });
  }
}
{
  const T3 = '3d Cliente denuncia "não fez o serviço"';
  const { req: r, job: j } = await pedidoAteProposta(T3, cat.preco);
  if (j) {
    await pagar(T3, r, j); await mover(T3, j, 'en_route'); await mover(T3, j, 'arrived');
    await step(`${T3}: pagamento retido`, async () => { const x = await one(`select create_job_incident($1,$2,'provider_abandoned','foi embora depois de ver a avaria') r`, [CLIENT, j.id]); const p = await one(`select status from job_payments where job_id=$1`, [j.id]); return `${JSON.stringify(x.r)}; pagamento=${p.status}`; });
    await step(`${T3}: mestre já não pode concluir`, async () => { await as(PROV, `update jobs set status='awaiting_confirmation' where id=$1`, [j.id]); throw new Error('conseguiu concluir um serviço em disputa'); }, 'job_disputed');
  }
}
{
  const T3 = '3e Pagar só diagnóstico';
  const { req: r, job: j } = await pedidoAteProposta(T3, cat.preco + 500);
  if (j) await pagar(T3, r, j, true);
}
{
  const T3 = '3f Serviço por hora (3h)';
  if (catHora) await pedidoAteProposta(T3, null, { catalogo: catHora.id, categoria: catHora.category_id, horas: 3 });
}

await c.query('rollback');
await c.end();
for (const [s, n, i] of results) console.log(`${s} ${n}${i ? ' — ' + (typeof i === 'string' ? i : JSON.stringify(i)) : ''}`);
