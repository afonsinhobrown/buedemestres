import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireJobAccess } from '@/lib/api-auth'
import { INCIDENT_ERRORS } from '@/lib/incidents'

export const dynamic = 'force-dynamic'

/**
 * O mestre informa que não vai fazer o serviço.
 * Antes de chegar: reembolso total ao cliente e multa ao mestre.
 * Depois de chegar (diagnóstico feito): pagamento retido em disputa; a equipa decide.
 * Body: { jobId, reason }
 */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}))
    const identifier: string | undefined = body.jobId || body.requestId
    const reason = String(body.reason || '').trim()
    if (!identifier) return NextResponse.json({ ok: false, error: 'jobId em falta' }, { status: 400 })

    const access = await requireJobAccess(req, identifier, 'provider')
    if (access.response) return access.response

    const { rows } = await db.query<{ result: { ok: boolean; error?: string; outcome?: string; ticket?: number } }>(
      `select public.provider_withdraw_job($1, $2, $3) as result`,
      [access.actor.userId, access.job.id, reason]
    )
    const result = rows[0]?.result
    if (!result?.ok) {
      const code = result?.error || 'erro'
      return NextResponse.json(
        { ok: false, error: INCIDENT_ERRORS[code] || code },
        { status: code === 'forbidden' ? 403 : 409 }
      )
    }
    return NextResponse.json({ ok: true, outcome: result.outcome, ticket: result.ticket ?? null })
  } catch (error) {
    console.error('[jobs/withdraw]', error)
    return NextResponse.json({ ok: false, error: 'indisponível' }, { status: 502 })
  }
}
