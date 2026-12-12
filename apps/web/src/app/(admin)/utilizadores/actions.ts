'use server'

import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { revalidatePath } from 'next/cache'

export async function setUtilizadorAtivo(profileId: string, active: boolean) {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) {
    return { error: 'Sem permissão para alterar utilizadores.' }
  }
  if (!profileId) return { error: 'Utilizador inválido.' }
  if (profileId === session.userId) {
    return { error: 'Não podes bloquear a tua própria conta.' }
  }

  try {
    await db.transaction(async (client) => {
      const { rows } = await client.query<{ role: string; full_name: string }>(
        `select role, full_name from profiles where id = $1 for update`,
        [profileId]
      )
      const target = rows[0]
      if (!target) throw new Error('Utilizador não encontrado.')
      if (!['client', 'provider'].includes(target.role)) {
        throw new Error('Não é possível bloquear contas da equipa.')
      }

      await client.query(
        `update profiles set is_active = $2, updated_at = now() where id = $1`,
        [profileId, active]
      )

      await client.query(
        `update auth.users set banned_until = $2 where id = $1`,
        [profileId, active ? null : 'infinity']
      )

      if (active) {
        // Fecha banimentos em aberto (ex.: pagamento fora da plataforma).
        await client.query(
          `update account_bans set lifted_at = now(), lifted_by = $2 where profile_id = $1 and lifted_at is null`,
          [profileId, session.userId]
        )
      }

      if (!active) {
        await client.query(`delete from auth.sessions where user_id = $1`, [profileId])
        await client.query(
          `update auth.refresh_tokens set revoked = true, updated_at = now() where user_id = $1::text`,
          [profileId]
        )
      }

      await client.query(
        `insert into audit_logs(actor_id, action, entity, entity_id, meta)
         values ($1, $2, 'profiles', $3, $4::jsonb)`,
        [
          session.userId,
          active ? 'activate_user' : 'block_user',
          profileId,
          JSON.stringify({ role: target.role, active, full_name: target.full_name }),
        ]
      )
    })

    revalidatePath('/utilizadores')
    return { success: true }
  } catch (error) {
    console.error('[setUtilizadorAtivo]', error)
    return {
      error: error instanceof Error ? error.message : 'Não foi possível alterar o utilizador.',
    }
  }
}
