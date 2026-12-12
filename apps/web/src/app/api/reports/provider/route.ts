import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireJobAccess } from '@/lib/api-auth'
import { INCIDENT_ERRORS } from '@/lib/incidents'

export const dynamic = 'force-dynamic'

/**
 * Compatibilidade com builds antigos: "mestre diferente do atribuído".
 * Os builds novos usam /api/reports/incident com o tipo escolhido.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}))
    const identifier: string | undefined = body.jobId || body.requestId
    const reason: string = String(body.reason || '').trim()
    if (!identifier) return NextResponse.json({ ok: false, error: 'jobId em falta' }, { status: 400 })

    const access = await requireJobAccess(req, identifier, 'client')
    if (access.response) return access.response

    const { rows } = await db.query<{ result: { ok: boolean; error?: string; ticket?: number } }>(
      `select public.create_job_incident($1, $2, 'identity_mismatch', $3) as result`,
      [access.actor.userId, access.job.id, reason]
    )
    const result = rows[0]?.result
    if (!result?.ok) {
      const code = result?.error || 'erro'
      return NextResponse.json({ ok: false, error: INCIDENT_ERRORS[code] || code }, { status: 400 })
    }
    return NextResponse.json({ ok: true, ticket: result.ticket ?? null })
  } catch (error) {
    console.error('[reports/provider]', error)
    return NextResponse.json({ ok: false, error: 'indisponível' }, { status: 502 })
  }
}
