import type { PoolClient } from 'pg';
import { db } from '@/lib/db';
import { createPaySuitePayout, getPaySuitePayoutByReference, isDefinitiveRejection, type PaySuitePayoutMethod } from '@/lib/paysuite';

type PayoutRow = {
  id: string;
  provider_id: string;
  amount: string;
  method: string;
  msisdn: string | null;
  status: string;
  provider_ref: string | null;
  account_name: string | null;
  bank_name: string | null;
  account_number: string | null;
};

type PayoutBatchRow = {
  id: string;
  provider_id: string;
  amount: string;
  status: string;
  provider_ref: string | null;
};

function digits(value: string | null): string {
  return String(value || '').replace(/\D/g, '');
}

function telefoneLocal(value: string | null): string | null {
  let d = digits(value);
  if (d.startsWith('258') && d.length === 12) d = d.slice(3);
  return d.length === 9 ? d : null;
}

function webhookUrlFor(origin?: string): string | undefined {
  const site = process.env.NEXT_PUBLIC_SITE_URL || '';
  const base = origin || (/^https:\/\//i.test(site) ? site : '');
  if (!base) return process.env.PAYSUITE_WEBHOOK_URL || undefined;
  return `${base.replace(/\/$/, '')}/api/webhooks/paysuite`;
}

function newPayoutReference(): string {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `BMPAY${stamp}${rand}`.slice(0, 30);
}

function resolveBeneficiary(
  method: string,
  msisdn: string | null,
  accountName: string | null,
  accountNumber: string | null
): { method: PaySuitePayoutMethod; beneficiary: { phone?: string; nib?: string; holder: string } } | { error: string } {
  if (method === 'mpesa' || method === 'emola') {
    const phone = telefoneLocal(msisdn);
    if (!phone) return { error: 'Número de telemóvel inválido' };
    return { method, beneficiary: { phone, holder: accountName || 'Mestre' } };
  }
  if (method === 'bank_transfer') {
    const nib = digits(accountNumber);
    if (nib.length !== 21) return { error: 'NIB inválido' };
    return { method: 'bank', beneficiary: { nib, holder: accountName || 'Mestre' } };
  }
  return { error: 'Método de pagamento não suportado' };
}

export type DispatchResult = 'sent' | 'skipped' | 'failed' | 'unknown';

/**
 * Envia um pedido de saque para a PaySuite. Idempotente: só processa payouts
 * em `pending`; uma segunda chamada devolve skipped.
 */
export async function dispatchPayout(payoutId: string, origin?: string): Promise<DispatchResult> {
  const { rows } = await db.query<PayoutRow>(
    `select id, provider_id, amount, method, msisdn, status, provider_ref,
            account_name, bank_name, account_number
       from payouts where id = $1 limit 1`,
    [payoutId]
  );
  const payout = rows[0];
  if (!payout || payout.status !== 'pending') return 'skipped';

  const resolved = resolveBeneficiary(
    payout.method,
    payout.msisdn,
    payout.account_name,
    payout.account_number
  );
  if ('error' in resolved) {
    await markPayoutFailed(payout, resolved.error);
    return 'failed';
  }

  const reference = newPayoutReference();

  const claim = await db.query(
    `update payouts set status = 'processing', provider_ref = $2
      where id = $1 and status = 'pending' returning id`,
    [payout.id, reference]
  );
  if (claim.rowCount === 0) return 'skipped';

  try {
    await createPaySuitePayout({
      amountMZN: Number(payout.amount),
      reference,
      method: resolved.method,
      beneficiary: resolved.beneficiary,
      description: `Saque Bué de Mestres — ${payout.id}`,
      webhookUrl: webhookUrlFor(origin),
    });
    return 'sent';
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Falha ao enviar o pagamento';
    console.error('[payouts] dispatch failed', message);
    if (!isDefinitiveRejection(error)) {
      // Sem resposta certa o dinheiro pode ter saído: fica em processamento e
      // só volta à carteira se a PaySuite (ou a equipa) disser que falhou.
      await db.query(
        `update payouts set failure_reason = $2 where id = $1 and status = 'processing'`,
        [payout.id, `Por verificar na PaySuite: ${message}`]
      );
      return 'unknown';
    }
    await failPayoutByReference(reference, message);
    return 'failed';
  }
}

export type BatchDispatchSummary = {
  skipped: boolean;
  batches: number;
  sent: number;
  failed: number;
  unknown: number;
};

/**
 * Lote diário: agrupa os saques pendentes do mesmo mestre (mesmos dados de
 * pagamento) num único payout PaySuite, até 1 lote por mestre por dia
 * (hora local de Maputo >= app_settings.payout_batch_hour).
 */
export async function dispatchPendingPayoutBatches(origin?: string): Promise<BatchDispatchSummary> {
  const summary: BatchDispatchSummary = { skipped: false, batches: 0, sent: 0, failed: 0, unknown: 0 };

  const hourRes = await db.query<{ hour: number; batch_hour: number | null }>(
    `select extract(hour from (now() at time zone 'Africa/Maputo'))::int as hour,
            (select (value #>> '{}')::numeric from app_settings where key = 'payout_batch_hour' limit 1) as batch_hour`
  );
  const currentHour = Number(hourRes.rows[0]?.hour ?? 0);
  const configuredHour = Number(hourRes.rows[0]?.batch_hour);
  const batchHour = Number.isFinite(configuredHour) && configuredHour >= 0 && configuredHour <= 23
    ? Math.floor(configuredHour)
    : 18;
  if (currentHour < batchHour) {
    summary.skipped = true;
    return summary;
  }

  const { rows: pendingRows } = await db.query<PayoutRow>(
    `select p.id, p.provider_id, p.amount, p.method, p.msisdn, p.status, p.provider_ref,
            p.account_name, p.bank_name, p.account_number
       from payouts p
      where p.status = 'pending'
        and not exists (
          select 1 from payout_batches pb
           where pb.provider_id = p.provider_id
             and pb.status <> 'failed'
             and (pb.created_at at time zone 'Africa/Maputo')::date
                 = (now() at time zone 'Africa/Maputo')::date
        )
      order by p.created_at asc
      limit 500`
  );

  if (pendingRows.length === 0) return summary;

  const groups = new Map<string, PayoutRow[]>();
  for (const row of pendingRows) {
    const key = [
      row.provider_id,
      row.method,
      row.msisdn || '',
      row.account_name || '',
      row.bank_name || '',
      row.account_number || '',
    ].join('|');
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }

  let processedGroups = 0;
  for (const group of groups.values()) {
    if (processedGroups >= 20) break;
    processedGroups += 1;

    const first = group[0];
    const resolved = resolveBeneficiary(first.method, first.msisdn, first.account_name, first.account_number);
    if ('error' in resolved) {
      for (const row of group) await markPayoutFailed(row, resolved.error);
      summary.failed += 1;
      continue;
    }

    const reference = newPayoutReference();
    const ids = group.map((row) => row.id);

    const claim = await db.transaction(async (client) => {
      const { rows: locked } = await client.query<{ id: string; amount: string }>(
        `select id, amount from payouts
          where id = any($1::uuid[]) and status = 'pending'
          for update skip locked`,
        [ids]
      );
      if (locked.length === 0) return null;
      const amount = locked.reduce((sum, row) => sum + Number(row.amount || 0), 0);
      if (!(amount > 0)) return null;

      const { rows: batchRows } = await client.query<{ id: string }>(
        `insert into payout_batches(provider_id, amount, method, status, provider_ref, scheduled_for)
         values ($1, $2, $3::payment_method, 'processing', $4, now())
         returning id`,
        [first.provider_id, amount.toFixed(2), first.method, reference]
      );
      const batchId = batchRows[0].id;
      await client.query(
        `update payouts set status = 'processing', batch_id = $2
          where id = any($1::uuid[])`,
        [locked.map((row) => row.id), batchId]
      );
      return { batchId, amount };
    });

    if (!claim) continue;

    try {
      await createPaySuitePayout({
        amountMZN: claim.amount,
        reference,
        method: resolved.method,
        beneficiary: resolved.beneficiary,
        description: `Saque Bué de Mestres — lote ${claim.batchId}`,
        webhookUrl: webhookUrlFor(origin),
      });
      summary.batches += 1;
      summary.sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Falha ao enviar o pagamento';
      console.error('[payouts] batch dispatch failed', message);
      if (!isDefinitiveRejection(error)) {
        await db.query(
          `update payout_batches set failure_reason = $2 where id = $1 and status = 'processing'`,
          [claim.batchId, `Por verificar na PaySuite: ${message}`]
        );
        summary.unknown += 1;
        continue;
      }
      await failPayoutBatchByReference(reference, message);
      summary.failed += 1;
    }
  }

  return summary;
}

async function markPayoutFailed(payout: PayoutRow, reason: string) {
  await db.transaction(async (client) => {
    const updated = await client.query(
      `update payouts set status = 'failed', failure_reason = $2
        where id = $1 and status = 'pending'`,
      [payout.id, reason]
    );
    // Outro processo já tratou deste saque: não devolver o valor outra vez.
    if (updated.rowCount === 0) return;
    await client.query(
      `select wallet_apply_earnings($1, 'refund', $2, 'Saque falhado — valor devolvido', null, $3::jsonb)`,
      [payout.provider_id, payout.amount, JSON.stringify({ payout_id: payout.id })]
    );
    await client.query(
      `insert into notifications(profile_id, type, title, body, data)
       values ($1, 'payout_failed', 'Pagamento não enviado', $2, $3::jsonb)`,
      [
        payout.provider_id,
        `O saque de MT ${payout.amount} falhou. O valor foi devolvido à tua carteira.`,
        JSON.stringify({ payout_id: payout.id }),
      ]
    );
  });
}

/**
 * A PaySuite confirmou um saque cujo valor já tinha sido devolvido à carteira:
 * volta a debitar o que houver e regista o que faltar para a equipa ver.
 */
async function redebitReturnedPayout(
  client: PoolClient,
  payout: { id: string; provider_id: string; amount: string },
  reference: string
): Promise<string | null> {
  const amount = Number(payout.amount);
  const { rows } = await client.query<{ balance: string }>(
    `select earnings_balance as balance from wallets where profile_id = $1 for update`,
    [payout.provider_id]
  );
  const debit = Math.min(amount, Math.max(0, Number(rows[0]?.balance ?? 0)));
  if (debit > 0) {
    await client.query(
      `select wallet_apply_earnings($1, 'withdrawal', $2, 'Saque confirmado depois da devolução', null, $3::jsonb)`,
      [payout.provider_id, (-debit).toFixed(2), JSON.stringify({ payout_id: payout.id, reference })]
    );
  }
  const missing = Number((amount - debit).toFixed(2));
  if (missing <= 0) return null;
  console.error(`[payouts] saque ${payout.id} pago após devolução; faltam MT ${missing} na carteira`);
  return `Pago depois de devolvido: faltam MT ${missing.toFixed(2)} na carteira do mestre`;
}

export async function confirmPayoutByReference(reference: string): Promise<'confirmed' | 'already' | 'not_found'> {
  const single = await db.transaction(async (client) => {
    const { rows } = await client.query<PayoutRow>(
      `select id, provider_id, amount, status from payouts where provider_ref = $1 limit 1 for update`,
      [reference]
    );
    const payout = rows[0];
    if (!payout) return 'not_found' as const;
    if (payout.status === 'completed') return 'already' as const;

    const note = payout.status === 'failed' ? await redebitReturnedPayout(client, payout, reference) : null;
    await client.query(
      `update payouts set status = 'completed', completed_at = now(), failure_reason = $2 where id = $1`,
      [payout.id, note]
    );
    await client.query(
      `insert into notifications(profile_id, type, title, body, data)
       values ($1, 'payout_completed', 'Pagamento enviado', $2, $3::jsonb)`,
      [
        payout.provider_id,
        `O saque de MT ${payout.amount} foi enviado para os teus dados de pagamento.`,
        JSON.stringify({ payout_id: payout.id, reference }),
      ]
    );
    return 'confirmed' as const;
  });
  if (single !== 'not_found') return single;

  return db.transaction(async (client) => {
    const { rows } = await client.query<PayoutBatchRow>(
      `select id, provider_id, amount, status from payout_batches where provider_ref = $1 limit 1 for update`,
      [reference]
    );
    const batch = rows[0];
    if (!batch) return 'not_found' as const;
    if (batch.status === 'completed') return 'already' as const;

    const notes: string[] = [];
    if (batch.status === 'failed') {
      const { rows: returned } = await client.query<PayoutRow>(
        `select id, provider_id, amount, status from payouts
          where batch_id = $1 and status = 'failed' for update`,
        [batch.id]
      );
      for (const payout of returned) {
        const note = await redebitReturnedPayout(client, payout, reference);
        if (note) notes.push(note);
      }
    }
    await client.query(
      `update payout_batches set status = 'completed', paid_at = now(), failure_reason = $2 where id = $1`,
      [batch.id, notes.length ? notes.join('; ') : null]
    );
    await client.query(
      `update payouts set status = 'completed', completed_at = now(), failure_reason = null
        where batch_id = $1 and status <> 'completed'`,
      [batch.id]
    );
    await client.query(
      `insert into notifications(profile_id, type, title, body, data)
       values ($1, 'payout_completed', 'Pagamento enviado', $2, $3::jsonb)`,
      [
        batch.provider_id,
        `O saque de MT ${batch.amount} foi enviado para os teus dados de pagamento.`,
        JSON.stringify({ batch_id: batch.id, reference }),
      ]
    );
    return 'confirmed' as const;
  });
}

export async function failPayoutBatchByReference(
  reference: string,
  reason?: string
): Promise<'failed' | 'already' | 'not_found'> {
  const message = reason || 'Falha no envio';
  return db.transaction(async (client) => {
    const { rows } = await client.query<PayoutBatchRow>(
      `select id, provider_id, amount, status from payout_batches
        where provider_ref = $1 limit 1 for update`,
      [reference]
    );
    const batch = rows[0];
    if (!batch) return 'not_found' as const;
    if (batch.status === 'failed' || batch.status === 'completed') return 'already' as const;

    await client.query(
      `update payout_batches set status = 'failed', failure_reason = $2 where id = $1`,
      [batch.id, message]
    );

    const { rows: members } = await client.query<PayoutRow>(
      `select id, provider_id, amount, status from payouts
        where batch_id = $1 and status in ('pending', 'processing')
        for update`,
      [batch.id]
    );

    for (const member of members) {
      await client.query(
        `update payouts set status = 'failed', failure_reason = $2 where id = $1`,
        [member.id, message]
      );
      await client.query(
        `select wallet_apply_earnings($1, 'refund', $2, 'Saque falhado — valor devolvido', null, $3::jsonb)`,
        [member.provider_id, member.amount, JSON.stringify({ payout_id: member.id, batch_id: batch.id, reference })]
      );
    }

    if (members.length > 0) {
      await client.query(
        `insert into notifications(profile_id, type, title, body, data)
         values ($1, 'payout_failed', 'Pagamento não enviado', $2, $3::jsonb)`,
        [
          batch.provider_id,
          `O saque de MT ${batch.amount} falhou. O valor foi devolvido à tua carteira.`,
          JSON.stringify({ batch_id: batch.id, reference }),
        ]
      );
    }

    return 'failed' as const;
  });
}

export async function failPayoutByReference(
  reference: string,
  reason?: string
): Promise<'failed' | 'already' | 'not_found'> {
  const result = await db.transaction(async (client) => {
    const { rows } = await client.query<PayoutRow>(
      `select id, provider_id, amount, status from payouts where provider_ref = $1 limit 1 for update`,
      [reference]
    );
    const payout = rows[0];
    if (!payout) return 'not_found' as const;
    if (payout.status === 'failed' || payout.status === 'completed') return 'already' as const;

    await client.query(
      `update payouts set status = 'failed', failure_reason = $2 where id = $1`,
      [payout.id, reason || 'Falha no envio']
    );
    await client.query(
      `select wallet_apply_earnings($1, 'refund', $2, 'Saque falhado — valor devolvido', null, $3::jsonb)`,
      [payout.provider_id, payout.amount, JSON.stringify({ payout_id: payout.id, reference })]
    );
    await client.query(
      `insert into notifications(profile_id, type, title, body, data)
       values ($1, 'payout_failed', 'Pagamento não enviado', $2, $3::jsonb)`,
      [
        payout.provider_id,
        `O saque de MT ${payout.amount} falhou. O valor foi devolvido à tua carteira.`,
        JSON.stringify({ payout_id: payout.id, reference }),
      ]
    );
    return 'failed' as const;
  });

  if (result === 'not_found') {
    return failPayoutBatchByReference(reference, reason);
  }
  return result;
}

/** Rejeita um pedido pendente pela equipa e devolve o valor à carteira. */
export async function rejectPayout(
  payoutId: string,
  reason = 'Rejeitado pela equipa'
): Promise<'rejected' | 'already' | 'not_found'> {
  const result = await db.transaction(async (client) => {
    const { rows } = await client.query<PayoutRow>(
      `select id, provider_id, amount, status from payouts where id = $1 for update`,
      [payoutId]
    );
    const payout = rows[0];
    if (!payout) return 'not_found' as const;
    if (payout.status !== 'pending') return 'already' as const;

    await client.query(
      `update payouts set status = 'failed', failure_reason = $2 where id = $1`,
      [payout.id, reason]
    );
    await client.query(
      `select wallet_apply_earnings($1, 'refund', $2, 'Saque rejeitado — valor devolvido', null, $3::jsonb)`,
      [payout.provider_id, payout.amount, JSON.stringify({ payout_id: payout.id })]
    );
    await client.query(
      `insert into notifications(profile_id, type, title, body, data)
       values ($1, 'payout_failed', 'Pagamento não aprovado', $2, $3::jsonb)`,
      [
        payout.provider_id,
        `O saque de MT ${payout.amount} não foi aprovado. O valor foi devolvido à tua carteira.`,
        JSON.stringify({ payout_id: payout.id }),
      ]
    );
    return 'rejected' as const;
  });

  return result;
}

/** Reconcilia payouts (individuais e lotes) em processamento consultando a PaySuite. */
export async function reconcileProcessingPayouts(): Promise<number> {
  const { rows } = await db.query<{ id: string; provider_ref: string }>(
    `select id, provider_ref from payouts
      where status = 'processing' and provider_ref is not null
      order by created_at asc limit 20`
  );
  let changed = 0;
  for (const row of rows) {
    const state = await getPaySuitePayoutByReference(row.provider_ref);
    if (state.paid) {
      await confirmPayoutByReference(row.provider_ref);
      changed += 1;
    } else if (state.failed) {
      await failPayoutByReference(
        row.provider_ref,
        `PaySuite reportou falha${state.status ? ` (${state.status})` : ''}`
      );
      changed += 1;
    }
  }

  const { rows: batchRows } = await db.query<{ id: string; provider_ref: string }>(
    `select id, provider_ref from payout_batches
      where status = 'processing' and provider_ref is not null
      order by created_at asc limit 20`
  );
  for (const batch of batchRows) {
    const state = await getPaySuitePayoutByReference(batch.provider_ref);
    if (state.paid) {
      await confirmPayoutByReference(batch.provider_ref);
      changed += 1;
    } else if (state.failed) {
      await failPayoutByReference(
        batch.provider_ref,
        `PaySuite reportou falha${state.status ? ` (${state.status})` : ''}`
      );
      changed += 1;
    }
  }

  return changed;
}
