import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireJobAccess } from '@/lib/api-auth'
import { INCIDENT_ERRORS } from '@/lib/incidents'

export const dynamic = 'force-dynamic'

/**
 * Denúncia de uma ocorrência num serviço, pelo cliente ou pelo mestre.
 * Body: { jobId, kind, description }
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}))
    const identifier: string | undefined = body.jobId || body.requestId
    const kind = String(body.kind || '').trim()
    const description = String(body.description || body.reason || '').trim()
    if (!identifier) return NextResponse.json({ ok: false, error: 'jobId em falta' }, { status: 400 })

    const access = await requireJobAccess(req, identifier, 'either')
    if (access.response) return access.response

    const { rows } = await db.query<{ result: { ok: boolean; error?: string; ticket?: number; payment_frozen?: boolean } }>(
      `select public.create_job_incident($1, $2, $3, $4) as result`,
      [access.actor.userId, access.job.id, kind, description]
    )
    const result = rows[0]?.result
    if (!result?.ok) {
      const code = result?.error || 'erro'
      return NextResponse.json(
        { ok: false, error: INCIDENT_ERRORS[code] || code },
        { status: code === 'forbidden' ? 403 : 400 }
      )
    }
    return NextResponse.json({ ok: true, ticket: result.ticket ?? null, paymentFrozen: Boolean(result.payment_frozen) })
  } catch (error) {
    console.error('[reports/incident]', error)
    return NextResponse.json({ ok: false, error: 'indisponível' }, { status: 502 })
  }
}
