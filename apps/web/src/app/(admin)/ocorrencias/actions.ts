'use server'

import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { revalidatePath } from 'next/cache'

export type IncidentAction = 'ban_both' | 'ban_target' | 'dismiss' | 'resolve'

export async function resolverOcorrencia(incidentId: string, action: IncidentAction, note: string) {
  const session = await verifySession()
  const podeBanir = ['admin', 'superadmin'].includes(session.role || '')
  const podeArquivar = podeBanir || ['support', 'moderator'].includes(session.role || '')
  if (action.startsWith('ban') ? !podeBanir : !podeArquivar) {
    return { error: 'Sem permissão para esta decisão.' }
  }
  if (!incidentId) return { error: 'Ocorrência inválida.' }

  try {
    const { rows } = await db.query<{ result: { ok: boolean; error?: string; banned?: string[] } }>(
      `select public.resolve_job_incident($1, $2, $3, $4) as result`,
      [incidentId, action, session.userId, note.trim() || null]
    )
    const result = rows[0]?.result
    if (!result?.ok) return { error: result?.error === 'already_resolved' ? 'Já foi decidida.' : result?.error || 'Erro' }

    await db.query(
      `insert into audit_logs(actor_id, action, entity, entity_id, meta)
       values ($1, $2, 'job_incidents', $3, $4::jsonb)`,
      [session.userId, `incident_${action}`, incidentId, JSON.stringify({ note, banned: result.banned })]
    ).catch(() => {})

    revalidatePath('/ocorrencias')
    revalidatePath('/utilizadores')
    return { success: true, banned: result.banned?.length ?? 0 }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao decidir.' }
  }
}
