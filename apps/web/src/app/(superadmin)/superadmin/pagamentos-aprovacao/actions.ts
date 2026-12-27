'use server'

import { revalidatePath } from 'next/cache'
import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { confirmPayoutByReference, dispatchPayout, failPayoutByReference, rejectPayout } from '@/lib/payouts'
import { confirmPartnerPayoutByReference, failPartnerPayoutByReference } from '@/lib/platform-withdrawals'
import { getPaySuitePayoutByReference } from '@/lib/paysuite'

async function requireSuperadmin() {
  const session = await verifySession()
  if (session.role !== 'superadmin') throw new Error('Acesso restrito ao superadmin.')
  return session
}

export async function togglePayoutApproval(formData: FormData) {
  await requireSuperadmin()
  const enabled = String(formData.get('enabled')) === 'true'
  await db.query(
    `insert into app_settings(key, value, updated_at)
     values ('payout_require_approval', $1::jsonb, now())
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [JSON.stringify(enabled)]
  )
  revalidatePath('/superadmin/pagamentos-aprovacao')
  revalidatePath('/superadmin/financeiro')
}

export async function approvePayoutAction(formData: FormData) {
  await requireSuperadmin()
  const payoutId = String(formData.get('payoutId') || '')
  if (!payoutId) return
  await dispatchPayout(payoutId, process.env.NEXT_PUBLIC_SITE_URL || undefined)
  revalidatePath('/superadmin/pagamentos-aprovacao')
  revalidatePath('/superadmin/financeiro')
}

export async function rejectPayoutAction(formData: FormData) {
  await requireSuperadmin()
  const payoutId = String(formData.get('payoutId') || '')
  if (!payoutId) return
  await rejectPayout(payoutId, 'Rejeitado pela equipa da plataforma')
  revalidatePath('/superadmin/pagamentos-aprovacao')
  revalidatePath('/superadmin/financeiro')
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
  revalidatePath('/superadmin/pagamentos-aprovacao')
  revalidatePath('/superadmin/financeiro')
}
