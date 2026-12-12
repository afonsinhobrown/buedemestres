import { NextResponse } from 'next/server';
import { resolveCommissionRate } from '@/lib/commission';
import { db } from '@/lib/db';
import { buildPaymentReference, createPaySuiteCharge, type PaySuiteMethod } from '@/lib/paysuite';
import { getSandboxSettings } from '@/lib/sandbox';
import { getPlatformRates } from '@/lib/rates';
import { requireJobAccess } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

function mapMethod(method?: string): PaySuiteMethod | undefined {
  if (method === 'mpesa') return 'mpesa';
  if (method === 'emola') return 'emola';
  if (method === 'card' || method === 'credit_card') return 'credit_card';
  return undefined;
}

function paymentMethodColumn(method?: string): string {
  if (method === 'mpesa') return 'mpesa';
  if (method === 'emola') return 'emola';
  if (method === 'card' || method === 'credit_card') return 'manual';
  return 'manual';
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const identifier: string | undefined = body.jobId || body.requestId;
    const amount = Number(body.amount);
    const method: string | undefined = body.method;

    if (!identifier) return NextResponse.json({ ok: false, error: 'jobId em falta' }, { status: 400 });

    const access = await requireJobAccess(req, identifier, 'client');
    if (access.response) return access.response;
    const job = access.job;

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json({ ok: false, error: 'valor inválido' }, { status: 400 });
    }

    // Só a parte com turno pode agir. Enquanto o cliente espera o orçamento do
    // mestre, ou o mestre espera a resposta do cliente, o outro está bloqueado.
    if (job.turn_owner !== 'client') {
      return NextResponse.json(
        { ok: false, error: 'Agora não é a tua vez de pagar. Aguarda a resposta do mestre.' },
        { status: 409 }
      );
    }

    const sandbox = await getSandboxSettings();
    const rates = await getPlatformRates();

    if (sandbox.active && amount !== 11 && (amount < sandbox.min || amount > sandbox.max)) {
      return NextResponse.json(
        { ok: false, error: `No modo sandbox, o valor fixo do serviço é de MT 11.` },
        { status: 400 }
      );
    }

    // "Não concordo com o preço": o cliente paga só a deslocação/diagnóstico e
    // o mestre vai ao local. Só o servidor pode marcar o pedido assim.
    if (body.diagnostic === true) {
      const { rows: feeRows } = await db.query<{ fee: string | null }>(
        `select public.diagnostic_fee_for_request($1)::text as fee`,
        [job.request_id || job.id]
      );
      if (!(Number(feeRows[0]?.fee || 0) > 0)) {
        return NextResponse.json(
          { ok: false, error: 'Este serviço não tem deslocação/diagnóstico a pagar.' },
          { status: 409 }
        );
      }
      await db.query(
        `update service_requests set diagnostic_only = true, updated_at = now() where id = $1`,
        [job.request_id || job.id]
      );
    }

    // Breakdown autoritativo: total = serviço + deslocação. Fora do sandbox o
    // valor vem sempre da BD (tabelas administradas em /precos); o amount
    // enviado pelo cliente é apenas uma referência para o modo de teste.
    const { rows: totalRows } = await db.query<{
      total: { service_amount?: string | number; travel_amount?: string | number; total_amount?: string | number };
    }>(
      `select public.compute_service_total($1) as total`,
      [job.request_id || job.id]
    );
    const breakdown = totalRows[0]?.total || {};
    const serviceAmount = Number(breakdown.service_amount || 0);
    const travelAmount = Number(breakdown.travel_amount || 0);
    const quotedTotal = Number(breakdown.total_amount ?? serviceAmount + travelAmount);

    if (!sandbox.active && (!Number.isFinite(quotedTotal) || quotedTotal <= 0)) {
      return NextResponse.json(
        { ok: false, error: 'Total indisponível. Configura o preço do serviço em /precos antes de cobrar.' },
        { status: 409 }
      );
    }
    // O valor enviado pelo cliente nunca decide o preço fora do sandbox.
    const contractAmount = sandbox.active ? 11 : quotedTotal;

    const [{ rows: providerRows }, { rows: providerCompleted }, { rows: clientCompleted }] = await Promise.all([
      db.query<{ trial_ends_at: string | null }>(
        `select trial_ends_at from provider_profiles where profile_id = $1 limit 1`,
        [job.provider_id]
      ),
      db.query<{ count: string }>(
        `select count(*)::text as count from jobs where provider_id = $1 and status = 'completed'`,
        [job.provider_id]
      ),
      db.query<{ count: string }>(
        `select count(*)::text as count from jobs where client_id = $1 and status = 'completed'`,
        [job.client_id]
      ),
    ]);

    const trialActive = Boolean(
      providerRows[0]?.trial_ends_at && new Date(providerRows[0].trial_ends_at).getTime() > Date.now()
    );
    const providerCount = Number(providerCompleted[0]?.count || 0);
    const clientCount = Number(clientCompleted[0]?.count || 0);

    const trialEligible = trialActive && providerCount < rates.trialServices;
    // Período grátis (até 28 Fev 2027): sem comissão para o mestre.
    const commissionRate = rates.masterFeesWaived ? 0 : resolveCommissionRate(rates, trialEligible);

    const nextClientService = clientCount + 1;
    const clientDiscount =
      rates.loyaltyClientThreshold > 0 &&
      (nextClientService === rates.loyaltyClientThreshold ||
        (nextClientService > rates.loyaltyClientThreshold &&
          (nextClientService - rates.loyaltyClientThreshold) % 10 === 0))
        ? rates.loyaltyDiscountPct / 100
        : 0;

    const chargedAmount = sandbox.active ? 11 : Number((contractAmount * (1 - clientDiscount)).toFixed(2));
    const commission = Number((chargedAmount * commissionRate).toFixed(2));
    // O mestre recebe o valor integral do serviço; a comissão é debitada
    // separadamente do saldo de operação (migrations/0253).
    const payout = chargedAmount;
    const storedCommissionRate = chargedAmount > 0 ? commission / chargedAmount : 0;
    const discount = Number((contractAmount - chargedAmount).toFixed(2));
    const pricingSnapshot = {
      service_amount: serviceAmount,
      travel_amount: travelAmount,
      quoted_total: quotedTotal,
      charged_total: chargedAmount,
      commission_base: chargedAmount,
      discount,
    };

    const reference = buildPaymentReference();
    // O webhook tem de apontar para a instância que criou o pagamento.
    // O valor fixo em PAYSUITE_WEBHOOK_URL pode estar desactualizado (ex.:
    // aponta para um antigo deploy) e as confirmações perdem-se.
    const origin = new URL(req.url).origin;
    const isLocalOrigin = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
    const publicOrigin = isLocalOrigin
      ? String(process.env.NEXT_PUBLIC_SITE_URL || process.env.PAYSUITE_WEBHOOK_URL || origin)
          .replace(/\/api\/webhooks\/paysuite$/, '')
          .replace(/\/$/, '')
      : origin;
    const webhookUrl = isLocalOrigin
      ? process.env.PAYSUITE_WEBHOOK_URL || undefined
      : `${origin}/api/webhooks/paysuite`;
    const returnUrl = `${publicOrigin}/apps/cliente-v2`;

    const charge = await createPaySuiteCharge({
      amountMZN: chargedAmount,
      reference,
      method: mapMethod(method),
      description: `Bué de Mestres — ${reference}`,
      webhookUrl,
      returnUrl,
    });

    await db.query(
      `update jobs
          set agreed_amount = $2,
              price_proposed = $2,
              status = case when status = 'cancelled' then 'price_proposed' else status end,
              cancel_reason = null,
              turn_owner = 'client',
              turn_expires_at = now() + interval '15 minutes',
              negotiation_state = 'pagamento_em_curso',
              last_activity_at = now(),
              travel_fee = $3,
              pricing_snapshot = coalesce(pricing_snapshot, '{}'::jsonb) || $4::jsonb,
              updated_at = now()
        where id = $1`,
      [job.id, contractAmount, travelAmount, JSON.stringify(pricingSnapshot)]
    );

    await db.query(
      `insert into job_payments
         (job_id, client_id, provider_id, amount, commission_rate, commission_amount,
          provider_payout, method, status, provider_ref,
          labor_amount, parts_amount, travel_credit, pricing_snapshot)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'pending_payment',$9,$10,0,$11,$12)
       on conflict (job_id) do update set
         amount = excluded.amount,
         commission_rate = excluded.commission_rate,
         commission_amount = excluded.commission_amount,
         provider_payout = excluded.provider_payout,
         method = excluded.method,
         status = 'pending_payment',
         provider_ref = excluded.provider_ref,
         labor_amount = excluded.labor_amount,
         parts_amount = excluded.parts_amount,
         travel_credit = excluded.travel_credit,
         pricing_snapshot = excluded.pricing_snapshot`,
      [job.id, job.client_id, job.provider_id, chargedAmount, storedCommissionRate, commission, payout,
       paymentMethodColumn(method), charge.reference, serviceAmount, travelAmount,
       JSON.stringify(pricingSnapshot)]
    );

    return NextResponse.json({
      ok: true,
      reference: charge.reference,
      chargeId: charge.id,
      checkoutUrl: charge.checkoutUrl ?? null,
      status: charge.status,
      amount: chargedAmount,
      originalAmount: contractAmount,
      clientAmount: amount,
      discount,
      breakdown: pricingSnapshot,
      commissionRate,
      trial: trialEligible,
      sandbox: sandbox.active,
    });
  } catch (error) {
    console.error('[payments/charge]', error);
    return NextResponse.json({ ok: false, error: 'pagamento indisponível' }, { status: 502 });
  }
}
