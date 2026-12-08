import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { deleteSession } from '@/lib/session'
import { forgetApiActor, isStaffRole, requireApiActor } from '@/lib/api-auth'

export const dynamic = 'force-dynamic'

/**
 * Elimina a conta do próprio utilizador (requisito Google Play / App Store).
 * Funciona com a sessão web (cookie) ou com o token Supabase das apps.
 * A lógica está em public.delete_user_account (migração 0294).
 */
export async function POST(req: Request) {
  const auth = await requireApiActor(req)
  if (!auth.actor) return auth.response
  const { actor } = auth

  if (isStaffRole(actor.role)) {
    return NextResponse.json(
      { ok: false, error: 'Contas da equipa não podem ser eliminadas por aqui. Fala com o administrador.' },
      { status: 403 }
    )
  }

  try {
    const { rows } = await db.query<{ result: string }>(
      `select public.delete_user_account($1) as result`,
      [actor.userId]
    )
    const result = rows[0]?.result

    if (result === 'active_job') {
      return NextResponse.json(
        {
          ok: false,
          code: 'active_job',
          error: 'Tens um trabalho em curso. Conclui-o ou cancela-o antes de eliminar a conta.',
        },
        { status: 409 }
      )
    }

    if (result !== 'deleted' && result !== 'not_found') {
      return NextResponse.json({ ok: false, error: 'Não foi possível eliminar a conta.' }, { status: 500 })
    }

    forgetApiActor(actor.userId)
    if (actor.source === 'web') await deleteSession()

    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error('[account/delete]', error)
    return NextResponse.json({ ok: false, error: 'Serviço indisponível. Tenta novamente.' }, { status: 502 })
  }
}
