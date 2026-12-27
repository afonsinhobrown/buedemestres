import 'server-only'
import { SignJWT, jwtVerify } from 'jose'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { db } from './db'
import type { SessionPayload } from '@/types/database'

const SESSION_COOKIE = 'bdm_session'
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000 // 7 dias

function getEncodedKey() {
  const secret = process.env.AUTH_SECRET
  if (!secret) throw new Error('AUTH_SECRET não definido')
  return new TextEncoder().encode(secret)
}

export async function encrypt(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getEncodedKey())
}

export async function decrypt(
  token: string | undefined
): Promise<SessionPayload | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, getEncodedKey(), {
      algorithms: ['HS256'],
    })
    return payload as unknown as SessionPayload
  } catch {
    return null
  }
}

export async function createSession(
  userId: string,
  role: SessionPayload['role'],
  flags?: { mfaVerified?: boolean; mfaRequired?: boolean; mustChangePassword?: boolean }
): Promise<void> {
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS)
  const token = await encrypt({
    userId,
    role,
    expiresAt,
    mfaVerified: flags?.mfaVerified ?? false,
    mfaRequired: flags?.mfaRequired ?? false,
    mustChangePassword: flags?.mustChangePassword ?? false,
  })
  const store = await cookies()
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    expires: expiresAt,
    sameSite: 'lax',
    path: '/',
  })
}

export async function updateSession(): Promise<void> {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  const payload = await decrypt(token)
  if (!payload || !token) return

  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS)
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    expires: expiresAt,
    sameSite: 'lax',
    path: '/',
  })
}

export async function deleteSession(): Promise<void> {
  const store = await cookies()
  store.delete(SESSION_COOKIE)
}

/** Segundos de margem entre o relógio do servidor web e o da base de dados. */
const PASSWORD_CHANGE_MARGIN_S = 60

/**
 * Confirma na base de dados o que a cookie diz: a conta tem de estar activa, o
 * papel é o actual (não o do dia da entrada) e uma mudança de palavra-passe
 * termina as sessões abertas antes dela.
 */
export async function validateSessionPayload(
  payload: SessionPayload | null
): Promise<SessionPayload | null> {
  if (!payload?.userId) return null

  const { rows } = await db.query<{
    is_active: boolean
    role: SessionPayload['role']
    password_changed: string | null
  }>(
    `select p.is_active, p.role, extract(epoch from up.updated_at) as password_changed
       from profiles p
       left join user_passwords up on up.profile_id = p.id
      where p.id = $1
      limit 1`,
    [payload.userId]
  )
  const profile = rows[0]
  if (!profile?.is_active) return null

  const issuedAt = Number(payload.iat ?? 0)
  if (Number(profile.password_changed ?? 0) > issuedAt + PASSWORD_CHANGE_MARGIN_S) return null

  return { ...payload, role: profile.role }
}

/** Verifica sessão e devolve o payload; redireciona para /entrar se inválida */
export const verifySession = cache(async (): Promise<SessionPayload> => {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  const session = await validateSessionPayload(await decrypt(token))
  // `sessao=terminada` diz ao proxy para apagar a cookie; sem isso ele
  // devolvia o utilizador a /painel e ficava em ciclo.
  if (!session) redirect(token ? '/entrar?sessao=terminada' : '/entrar')
  return session
})

/** Devolve o payload sem redirecionar (páginas públicas) */
export const getOptionalSession = cache(async (): Promise<SessionPayload | null> => {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  return validateSessionPayload(await decrypt(token))
})
