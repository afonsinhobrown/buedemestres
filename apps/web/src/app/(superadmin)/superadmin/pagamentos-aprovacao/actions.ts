'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import {
  confirmPayoutByReference,
  dispatchSelectedPayouts,
  failPayoutByReference,
  rejectPayout,
  type BatchDispatchSummary,
} from '@/lib/payouts'
import { canSendPayouts } from '@/lib/payout-rules'
import { confirmPartnerPayoutByReference, failPartnerPayoutByReference } from '@/lib/platform-withdrawals'
import { getPaySuitePayoutByReference } from '@/lib/paysuite'

async function requireSuperadmin() {
  const session = await verifySession()
  if (session.role !== 'superadmin') throw new Error('Acesso restrito ao superadmin.')
  return session
}

async function requirePayoutSender() {
  const session = await verifySession()
  if (!canSendPayouts(session.role)) throw new Error('Sem permissão para enviar saques.')
  return session
}

function revalidatePayoutPages() {
  revalidatePath('/superadmin/pagamentos-aprovacao')
  revalidatePath('/superadmin/financeiro')
  revalidatePath('/saques')
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export async function togglePayoutApproval(formData: FormData) {
  await requireSuperadmin()
  const enabled = String(formData.get('enabled')) === 'true'
  await db.query(
    `insert into app_settings(key, value, updated_at)
     values ('payout_require_approval', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(enabled)]
  )
  revalidatePayoutPages()
}

/**
 * Envia os saques escolhidos. Recebe só os ids: o valor e a conta vêm sempre do
 * pedido do mestre e a equipa não os pode alterar.
 */
export async function sendPayoutsAction(
  payoutIds: string[]
): Promise<{ summary: BatchDispatchSummary } | { error: string }> {
  try {
    const session = await requirePayoutSender()
    const ids = Array.isArray(payoutIds)
      ? [...new Set(payoutIds.filter((id) => typeof id === 'string' && UUID.test(id)))].slice(0, 500)
      : []
    if (ids.length === 0) return { error: 'Escolhe pelo menos um saque.' }

    // Registar antes de enviar: fica sempre escrito quem mandou pagar.
    await db.query(
      `insert into audit_logs(actor_id, action, entity, entity_id, meta)
       values ($1, 'send_payouts', 'payouts', null, $2::jsonb)`,
      [session.userId, JSON.stringify({ ids })]
    )
    const summary = await dispatchSelectedPayouts(ids, process.env.NEXT_PUBLIC_SITE_URL || undefined)
    revalidatePayoutPages()
    return { summary }
  } catch (error) {
    console.error('[payouts] envio pela equipa falhou', error)
    revalidatePayoutPages()
    return { error: 'O envio foi interrompido. Actualiza a página e vê o estado antes de repetir.' }
  }
}

export async function rejectPayoutAction(payoutId: string): Promise<{ error?: string }> {
  try {
    const session = await requirePayoutSender()
    if (!UUID.test(String(payoutId))) return { error: 'Saque inválido.' }
    const result = await rejectPayout(payoutId, 'Rejeitado pela equipa da plataforma')
    if (result !== 'rejected') return { error: 'Este saque já não está pendente.' }
    await db.query(
      `insert into audit_logs(actor_id, action, entity, entity_id, meta)
       values ($1, 'reject_payout', 'payouts', $2, '{}'::jsonb)`,
      [session.userId, payoutId]
    )
    return {}
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Não foi possível rejeitar.' }
  } finally {
    revalidatePayoutPages()
  }
}

/**
 * Fecha à mão um envio sem resposta da PaySuite, depois de a equipa ver o
 * extracto. A PaySuite tem sempre a última palavra: se ela já souber o
 * resultado, vale o dela e não o do botão.
 */
export async function resolveUnknownTransferAction(formData: FormData) {
  const session = await requireSuperadmin()
  const kind = String(formData.get('kind') || '')
  const id = String(formData.get('id') || '')
  const paidByStaff = String(formData.get('paid')) === 'true'
  if (!id || !['payout', 'partner', 'refund'].includes(kind)) return

  let paid = paidByStaff
  if (kind === 'refund') {
    if (paid) await db.query(`select complete_job_refund($1)`, [id])
    else await db.query(`select fail_job_refund($1, 'A equipa confirmou que o estorno não saiu')`, [id])
  } else {
    const state = await getPaySuitePayoutByReference(id)
    if (state.paid) paid = true
    else if (state.failed) paid = false
    const reason = 'A equipa confirmou que o pagamento não saiu'
    if (kind === 'payout') {
      if (paid) await confirmPayoutByReference(id)
      else await failPayoutByReference(id, reason)
    } else if (paid) await confirmPartnerPayoutByReference(id)
    else await failPartnerPayoutByReference(id, reason)
  }

  await db.query(
    `insert into audit_logs(actor_id, action, entity, entity_id, meta)
     values ($1, 'resolve_unknown_transfer', $2, null, $3::jsonb)`,
    [session.userId, kind, JSON.stringify({ id, paid, paidByStaff })]
  )
  revalidatePayoutPages()
}
