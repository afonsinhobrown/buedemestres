import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { dispatchPendingPayoutBatches, notifyPayoutRequests, reconcileProcessingPayouts } from '@/lib/payouts';
import { reconcileProcessingPartnerPayouts } from '@/lib/platform-withdrawals';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Worker de saques. Chamado automaticamente pelo pg_cron (x-push-secret).
 * Agrupa os saques pendentes do mesmo mestre num único payout PaySuite
 * (lote diário, hora definida em app_settings.payout_batch_hour) e reconcilia
 * os que estão em processamento.
 */
export async function POST(req: Request) {
  const secret = process.env.PUSH_DISPATCH_SECRET;
  if (!secret) return NextResponse.json({ ok: false, error: 'worker não configurado' }, { status: 500 });
  if (req.headers.get('x-push-secret') !== secret) return NextResponse.json({ ok: false, error: 'não autorizado' }, { status: 401 });

  const origin = new URL(req.url).origin;
  const { rows: cfg } = await db.query<{ value: unknown }>(
    `select value from app_settings where key = 'payout_require_approval' limit 1`
  );
  const requireApproval = cfg[0]?.value === true || String(cfg[0]?.value) === 'true';

  await notifyPayoutRequests().catch((error) => console.error('[payouts] aviso de pedido falhou', error));

  let batches = 0;
  let sent = 0;
  let failed = 0;
  let skipped = false;
  if (!requireApproval) {
    const summary = await dispatchPendingPayoutBatches(origin);
    batches = summary.batches;
    sent = summary.sent;
    failed = summary.failed;
    skipped = summary.skipped;
  }

  const reconciled = await reconcileProcessingPayouts();
  const partnerReconciled = await reconcileProcessingPartnerPayouts();

  const { rows: pendingRows } = await db.query<{ count: number }>(
    `select count(*)::int as count from payouts where status = 'pending'`
  );

  return NextResponse.json({
    ok: true,
    approvalRequired: requireApproval,
    pending: Number(pendingRows[0]?.count ?? 0),
    batches,
    sent,
    failed,
    skipped,
    reconciled,
    partnerReconciled,
  });
}
