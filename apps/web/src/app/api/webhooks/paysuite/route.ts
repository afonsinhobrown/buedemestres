import { NextResponse } from 'next/server';
import { verifyPaySuiteWebhookSignature, REF_PREFIX } from '@/lib/paysuite';
import { confirmJobPaymentByReference, failJobPaymentByReference, confirmAddendumByReference, failAddendumByReference } from '@/lib/job-payment';
import { confirmPayoutByReference, failPayoutByReference } from '@/lib/payouts';
import { confirmPartnerPayoutByReference, failPartnerPayoutByReference } from '@/lib/platform-withdrawals';
import { confirmTopupByReference, failTopupByReference } from '@/lib/wallet-topup';
import { confirmRefundByPaymentId, failRefundByPaymentId } from '@/lib/refunds';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function isPaid(event: string, status: string): boolean {
  return (
    event === 'payment.success' ||
    event === 'payment.succeeded' ||
    event === 'payment.paid' ||
    ['paid', 'succeeded', 'completed', 'confirmed'].includes(status)
  );
}

function isFailed(event: string, status: string): boolean {
  return (
    event === 'payment.failed' ||
    event === 'payment.cancelled' ||
    event === 'payment.canceled' ||
    event === 'payment.expired' ||
    ['failed', 'falhou', 'cancelled', 'canceled', 'expired', 'declined', 'rejected'].includes(status)
  );
}

export async function POST(req: Request) {
  const raw = await req.text();
  const signature = req.headers.get('x-signature');

  if (!verifyPaySuiteWebhookSignature(raw, signature)) {
    return NextResponse.json({ received: true, error: 'invalid signature' }, { status: 400 });
  }

  let body: { event?: string; data?: { reference?: string; status?: string; id?: string; payment_id?: string } };
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ received: true, error: 'invalid json' }, { status: 400 });
  }

  const event = body.event ?? '';
  const reference = body.data?.reference;
  const status = String(body.data?.status ?? '').toLowerCase();
  const paymentId = body.data?.payment_id || body.data?.id || '';

  // Estornos: enviados por nós (POST /refunds). A referência é RF..., não a
  // nossa, por isso tratamos antes do filtro de prefixo, pelo payment_id.
  if (event.startsWith('refund.') || (reference && reference.startsWith('RF'))) {
    const refundPaid = isPaid(event, status);
    const refundFailed = isFailed(event, status);
    if (refundPaid) {
      const result = await confirmRefundByPaymentId(paymentId);
      return NextResponse.json({ received: true, result });
    }
    if (refundFailed) {
      const result = await failRefundByPaymentId(paymentId, 'PaySuite reportou falha no estorno');
      return NextResponse.json({ received: true, result });
    }
    return NextResponse.json({ received: true, ignored: event || status });
  }

  if (
    !reference ||
    (!reference.startsWith(REF_PREFIX) &&
      !reference.startsWith('BMTOP') &&
      !reference.startsWith('BMPAY') &&
      !reference.startsWith('BMPRT'))
  ) {
    return NextResponse.json({ received: true, ignored: true });
  }

  try {
    if (reference.startsWith('BMPRT')) {
      const paid = isPaid(event, status) || event === 'payout.success' || event === 'payout.completed';
      const failed = isFailed(event, status) || event === 'payout.failed';
      if (paid) {
        const result = await confirmPartnerPayoutByReference(reference);
        return NextResponse.json({ received: true, result });
      }
      if (failed) {
        const result = await failPartnerPayoutByReference(reference, 'PaySuite reportou falha no payout do sócio');
        return NextResponse.json({ received: true, result });
      }
      return NextResponse.json({ received: true, ignored: event || status });
    }

    if (reference.startsWith('BMPAY')) {
      const payoutPaid = isPaid(event, status) || event === 'payout.success' || event === 'payout.completed';
      const payoutFailed = isFailed(event, status) || event === 'payout.failed';
      if (payoutPaid) {
        const result = await confirmPayoutByReference(reference);
        return NextResponse.json({ received: true, result });
      }
      if (payoutFailed) {
        const detail = event || status;
        const result = await failPayoutByReference(
          reference,
          `PaySuite reportou falha no payout${detail ? ` (${detail})` : ''}`
        );
        return NextResponse.json({ received: true, result });
      }
      return NextResponse.json({ received: true, ignored: event || status });
    }

    if (reference.startsWith('BMTOP')) {
      if (isPaid(event, status)) {
        const result = await confirmTopupByReference(reference);
        return NextResponse.json({ received: true, result });
      }
      if (isFailed(event, status)) {
        const result = await failTopupByReference(reference);
        return NextResponse.json({ received: true, result });
      }
      return NextResponse.json({ received: true, ignored: event || status });
    }

    if (isPaid(event, status)) {
      const result = await confirmJobPaymentByReference(reference, paymentId || null);
      if (result === 'not_found') {
        const addendum = await confirmAddendumByReference(reference);
        return NextResponse.json({ received: true, result: addendum });
      }
      return NextResponse.json({ received: true, result });
    }
    if (isFailed(event, status)) {
      const result = await failJobPaymentByReference(reference);
      if (result.result === 'not_found') {
        const addendum = await failAddendumByReference(reference);
        return NextResponse.json({ received: true, result: addendum });
      }
      return NextResponse.json({ received: true, result });
    }
    return NextResponse.json({ received: true, ignored: event || status });
  } catch (error) {
    console.error('[webhooks/paysuite]', error);
    return NextResponse.json({ received: false }, { status: 500 });
  }
}
