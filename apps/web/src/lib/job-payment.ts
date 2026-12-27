import type { PoolClient } from 'pg';
import { db } from '@/lib/db';
import { notify } from '@/lib/pusher';
import { canConfirmPayment, canFailPaymentAfterGrace, PAYMENT_PROCESSING_GRACE_MINUTES } from '@/lib/job-payment-state';

type PaymentRow = {
  id: string;
  job_id: string;
  provider_id: string;
  amount: string;
  status: string;
  created_at: string;
};

/**
 * Marca um pagamento como falhado/cancelado. Só desce de 'pending_payment'
 * para 'failed' — nunca toca num pagamento já retido ou libertado.
 * Enquanto o pagamento está dentro da tolerância de 10 minutos, devolve
 * 'processing' e não altera o estado: PaySuite pode ainda confirmar.
 * Idempotente: pode ser chamado pelo polling, pelo webhook e pelo cliente.
 */
async function markPaymentFailed(
  findBy: 'reference' | 'job',
  value: string
): Promise<{
  result: 'failed' | 'already' | 'not_found' | 'processing';
  jobId?: string;
  retryAfterSeconds?: number;
}> {
  const outcome = await db.transaction(async (client) => {
    const { rows } = await client.query<PaymentRow>(
      findBy === 'reference'
        ? `select id, job_id, provider_id, amount, status, created_at
             from job_payments where provider_ref = $1 limit 1 for update`
        : `select jp.id, jp.job_id, jp.provider_id, jp.amount, jp.status, jp.created_at
             from job_payments jp
             join jobs j on j.id = jp.job_id
            where j.id = $1 or j.request_id = $1
            limit 1 for update of jp`,
      [value]
    );
    const pay = rows[0];
    if (!pay) return { result: 'not_found' as const };

    const retryAfterSeconds = Math.max(
      0,
      PAYMENT_PROCESSING_GRACE_MINUTES * 60 -
        Math.floor((Date.now() - new Date(pay.created_at).getTime()) / 1000)
    );

    if (!canFailPaymentAfterGrace(pay.status, pay.created_at)) {
      if (pay.status !== 'pending_payment') return { result: 'already' as const };
      return { result: 'processing' as const, jobId: pay.job_id, retryAfterSeconds };
    }

    await client.query(
      `update job_payments set status = 'failed' where id = $1 and status = 'pending_payment'`,
      [pay.id]
    );

    return { result: 'failed' as const, jobId: pay.job_id };
  });

  if (outcome.result === 'failed' && outcome.jobId) {
    try {
      await notify(`job-${outcome.jobId}`, 'payment-failed', { jobId: outcome.jobId });
    } catch {
      // Pusher é opcional
    }
  }

  return outcome;
}

export async function failJobPaymentByReference(reference: string) {
  return markPaymentFailed('reference', reference);
}

export async function failJobPaymentByJobId(identifier: string) {
  return markPaymentFailed('job', identifier);
}

type ConfirmResult = 'confirmed' | 'already' | 'not_found' | 'credited';

/** Dinheiro recebido que já não tem pedido onde entrar: vai para a carteira do cliente. */
async function creditClientWallet(
  client: PoolClient,
  clientId: string,
  amount: number,
  body: string,
  meta: Record<string, unknown>
) {
  await client.query(`insert into wallets(profile_id) values ($1) on conflict (profile_id) do nothing`, [clientId]);
  await client.query(
    `select wallet_apply($1, 'refund', $2, 'Pagamento sem pedido activo — devolvido à carteira', null, $3::jsonb)`,
    [clientId, amount.toFixed(2), JSON.stringify(meta)]
  );
  await client.query(
    `insert into notifications(profile_id, type, title, body, data)
     values ($1, 'refund_completed', 'Valor devolvido à tua carteira', $2, $3::jsonb)`,
    [clientId, body, JSON.stringify(meta)]
  );
}

type ConfirmRow = {
  id: string;
  job_id: string;
  client_id: string;
  amount: string;
  status: string;
  provider_ref: string | null;
  previous_refs: Record<string, number | string> | null;
};

/**
 * Marca um pagamento como retido (held) depois de a PaySuite confirmar.
 * Idempotente: pode ser chamado pelo polling e pelo webhook.
 *
 * Aceita também as referências anteriores do mesmo trabalho (o cliente abriu
 * um segundo pagamento e pagou o primeiro). Se o trabalho já estiver pago ou
 * cancelado, o valor é devolvido à carteira do cliente, uma única vez.
 */
export async function confirmJobPaymentByReference(
  reference: string,
  paymentId?: string | null
): Promise<ConfirmResult> {
  const outcome = await db.transaction(async (client) => {
    const columns = `id, job_id, client_id, amount, status, provider_ref,
                     pricing_snapshot->'previous_refs' as previous_refs`;
    let { rows } = await client.query<ConfirmRow>(
      `select ${columns} from job_payments where provider_ref = $1 limit 1 for update`,
      [reference]
    );
    if (!rows[0]) {
      ({ rows } = await client.query<ConfirmRow>(
        `select ${columns} from job_payments
          where pricing_snapshot->'previous_refs' ? $1 limit 1 for update`,
        [reference]
      ));
    }
    const pay = rows[0];
    if (!pay) return { result: 'not_found' as const };

    if (pay.provider_ref !== reference) {
      const previous = { ...(pay.previous_refs ?? {}) };
      const paid = Number(previous[reference]);
      delete previous[reference];
      const takesOver = canConfirmPayment(pay.status) && paid === Number(pay.amount);
      if (takesOver && pay.provider_ref) previous[pay.provider_ref] = Number(pay.amount);

      await client.query(
        `update job_payments
            set provider_ref = $2,
                provider_payment_id = case when $3::boolean then null else provider_payment_id end,
                pricing_snapshot = pricing_snapshot || jsonb_build_object('previous_refs', $4::jsonb)
          where id = $1`,
        [pay.id, takesOver ? reference : pay.provider_ref, takesOver, JSON.stringify(previous)]
      );

      if (!takesOver) {
        await creditClientWallet(
          client,
          pay.client_id,
          paid,
          `Recebemos um segundo pagamento de MT ${paid.toFixed(2)} para o mesmo pedido. O valor está na tua carteira.`,
          { job_id: pay.job_id, reference, source: 'duplicate_payment' }
        );
        return { result: 'credited' as const };
      }
    }

    if (!canConfirmPayment(pay.status)) {
      return { result: 'already' as const };
    }

    // A PaySuite confirmou um pagamento que já tínhamos como falhado
    // (corrida webhook/polling). Registar a divergência para monitorização.
    if (pay.status === 'failed') {
      console.warn(
        `[payment-divergence] job_payment ${pay.id} estava 'failed' e foi confirmado pela PaySuite (ref ${reference}).`
      );
    }

    await client.query(
      `update job_payments set status = 'held', held_at = now(),
              provider_payment_id = coalesce($2, provider_payment_id)
        where id = $1`,
      [pay.id, paymentId ?? null]
    );

    const { rows: jobRows } = await client.query<{ status: string }>(
      `select status::text as status from jobs where id = $1 for update`,
      [pay.job_id]
    );
    if (jobRows[0]?.status === 'cancelled') {
      // Pagou depois de o pedido ser cancelado: ninguém vai fazer o serviço.
      await client.query(
        `select refund_held_job_payment_full($1, 'wallet', 0, 'pagamento_apos_cancelamento')`,
        [pay.job_id]
      );
      await client.query(
        `insert into notifications(profile_id, type, title, body, data)
         values ($1, 'refund_completed', 'Valor devolvido à tua carteira', $2, $3::jsonb)`,
        [
          pay.client_id,
          `O teu pagamento de MT ${pay.amount} chegou depois de o pedido ser cancelado. O valor está na tua carteira.`,
          JSON.stringify({ job_id: pay.job_id, reference }),
        ]
      );
      return { result: 'credited' as const };
    }

    await client.query(
      `update jobs
          set status = 'price_agreed',
              agreed_amount = coalesce(agreed_amount, $2),
              negotiation_state = 'acordado',
              turn_owner = null,
              turn_expires_at = null,
              updated_at = now()
        where id = $1
          and status in ('scheduled', 'requested', 'accepted', 'price_proposed', 'puxado', 'price_agreed')`,
      [pay.job_id, pay.amount]
    );
    await client.query(
      `update service_requests
          set status = 'accepted', budget_max = $2, updated_at = now()
        where id = (select request_id from jobs where id = $1)
          and status in ('open', 'in_negotiation', 'accepted', 'price_proposed', 'puxado')`,
      [pay.job_id, pay.amount]
    );

    return { result: 'confirmed' as const, jobId: pay.job_id };
  });

  if (outcome.result === 'confirmed') {
    try {
      await notify(`job-${outcome.jobId}`, 'payment-held', { jobId: outcome.jobId });
    } catch {
      // Pusher é opcional
    }
  }

  return outcome.result;
}

type AddendumRow = {
  id: string;
  job_id: string;
  amount: string;
  status: string;
  client_id: string;
  provider_id: string;
  created_at: string;
};

export async function confirmAddendumByReference(reference: string): Promise<ConfirmResult> {
  const outcome = await db.transaction(async (client) => {
    const { rows } = await client.query<AddendumRow & { job_status: string; other_active: boolean }>(
      `select a.id, a.job_id, a.amount, a.status, j.client_id, j.provider_id,
              j.status::text as job_status,
              exists (select 1 from job_addenda o
                       where o.job_id = a.job_id and o.id <> a.id
                         and o.status in ('pending_payment', 'held')) as other_active
         from job_addenda a
         join jobs j on j.id = a.job_id
        where a.provider_ref = $1
        limit 1
        for update of a`,
      [reference]
    );
    const addendum = rows[0];
    if (!addendum) return { result: 'not_found' as const };
    if (!canConfirmPayment(addendum.status)) return { result: 'already' as const };

    if (['completed', 'cancelled'].includes(addendum.job_status) || addendum.other_active) {
      await client.query(`update job_addenda set status = 'refunded' where id = $1`, [addendum.id]);
      await creditClientWallet(
        client,
        addendum.client_id,
        Number(addendum.amount),
        `O pagamento do trabalho adicional (MT ${addendum.amount}) chegou tarde demais. O valor está na tua carteira.`,
        { job_id: addendum.job_id, addendum_id: addendum.id, reference, source: 'late_addendum' }
      );
      return { result: 'credited' as const };
    }

    await client.query(`update job_addenda set status = 'held', held_at = now() where id = $1`, [addendum.id]);
    return { result: 'confirmed' as const, jobId: addendum.job_id, addendumId: addendum.id };
  });

  if (outcome.result === 'confirmed') {
    try {
      await notify(`job-${outcome.jobId}`, 'addendum-paid', {
        jobId: outcome.jobId,
        addendumId: outcome.addendumId,
      });
    } catch {
      // Pusher é opcional
    }
  }

  return outcome.result;
}

export async function failAddendumByReference(
  reference: string
): Promise<'failed' | 'already' | 'not_found' | 'processing'> {
  const { rows } = await db.query<AddendumRow>(
    `select a.id, a.job_id, a.amount, a.status, a.created_at, j.client_id, j.provider_id
       from job_addenda a
       join jobs j on j.id = a.job_id
      where a.provider_ref = $1
      limit 1`,
    [reference]
  );
  const addendum = rows[0];
  if (!addendum) return 'not_found';
  if (addendum.status !== 'pending_payment') return 'already';
  if (!canFailPaymentAfterGrace(addendum.status, addendum.created_at)) {
    return 'processing';
  }

  await db.transaction(async (client) => {
    await client.query(
      `update job_addenda set status = 'failed' where id = $1 and status = 'pending_payment'`,
      [addendum.id]
    );
  });

  return 'failed';
}
