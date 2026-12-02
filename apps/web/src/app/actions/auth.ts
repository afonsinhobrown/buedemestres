'use server'

import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import bcrypt from 'bcryptjs'
import { db } from '@/lib/db'
import {
  RegisterSchema,
  LoginSchema,
  UpdateProfileSchema,
  ActivateProviderSchema,
  type ActionState,
} from '@/lib/validators/auth'
import { createSession, deleteSession, verifySession } from '@/lib/session'
import type { Profile } from '@/types/database'
import { slugify } from '@/lib/utils/slug'
import { emailSinteticoPorTelemovel, normalizarTelemovel } from '@/lib/identity'
import { getSupabaseAdmin } from '@/lib/supabase-admin'

// ─────────────────────────────────────────────
// REGISTO
// ─────────────────────────────────────────────
export async function registerAction(
  _prev: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const raw = {
    full_name: formData.get('full_name'),
    email: formData.get('email') ?? '',
    phone: formData.get('phone') ?? '',
    password: formData.get('password'),
    referral_code: formData.get('referral_code') ?? '',
  }

  const parsed = RegisterSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      success: false,
      message: 'Dados inválidos.',
      errors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { full_name, email: emailBruto, phone: telefoneBruto, password, referral_code } = parsed.data
  const email = emailBruto || null
  const phone = normalizarTelemovel(telefoneBruto)
  const requestedRedirect = String(formData.get('redirect') ?? '')
  const redirectTo =
    requestedRedirect.startsWith('/') && !requestedRedirect.startsWith('//')
      ? requestedRedirect
      : '/painel'

  if (email) {
    const existing = await db.query(
      'select id from profiles where email = $1',
      [email]
    )
    if (existing.rows.length > 0) {
      return {
        success: false,
        message: 'Este e-mail já está registado.',
        errors: { email: ['Este e-mail já está registado.'] },
      }
    }
  }

  if (phone) {
    const existing = await db.query(
      'select id from profiles where phone_login = $1',
      [phone]
    )
    if (existing.rows.length > 0) {
      return {
        success: false,
        message: 'Este telemóvel já está registado.',
        errors: { phone: ['Este telemóvel já está registado.'] },
      }
    }
  }

  const password_hash = await bcrypt.hash(password, 12)
  const emailAuth = email || (phone ? emailSinteticoPorTelemovel(phone) : null)
  if (!emailAuth) {
    return {
      success: false,
      message: 'Informa o e-mail ou o telemóvel.',
      errors: { phone: ['Informa o e-mail ou o telemóvel.'] },
    }
  }

  const admin = getSupabaseAdmin()
  let authUserId: string | null = null
  let authUserCreated = false

  if (admin) {
    const { data, error } = await admin.auth.admin.createUser({
      email: emailAuth,
      password,
      email_confirm: true,
      user_metadata: {
        full_name,
        phone,
        sem_email: !email,
        role: 'client',
        email_opt_in: false,
      },
    })

    if (error) {
      const message = error.message.toLowerCase()
      const duplicate =
        message.includes('already') ||
        message.includes('registered') ||
        message.includes('exists')
      return {
        success: false,
        message: duplicate
          ? 'Já existe uma conta com este e-mail ou telemóvel.'
          : 'Não foi possível criar a conta. Tenta novamente.',
        errors: duplicate
          ? { email: ['Já existe uma conta com este e-mail ou telemóvel.'] }
          : undefined,
      }
    }

    authUserId = data.user.id
    authUserCreated = true
  }

  try {
    const result = await db.transaction(async (client) => {
      const { rows } = await client.query<Profile>(
        `insert into profiles (id, full_name, email, phone, role)
         values (coalesce($4::uuid, gen_random_uuid()), $1, $2, $3, 'client')
         on conflict (id) do update
           set full_name = excluded.full_name,
               email = excluded.email,
               phone = excluded.phone,
               role = 'client'
         returning id, role`,
        [full_name, email, phone, authUserId]
      )
      const profile = rows[0]

      await client.query(
        `insert into user_passwords (profile_id, password_hash) values ($1, $2)
         on conflict (profile_id) do update set password_hash = excluded.password_hash`,
        [profile.id, password_hash]
      )

      await client.query(
        `insert into wallets (profile_id) values ($1) on conflict do nothing`,
        [profile.id]
      )

      if (referral_code) {
        const ref = await client.query(
          `select id from profiles where referral_code = $1`,
          [referral_code.toUpperCase()]
        )
        if (ref.rows.length > 0 && ref.rows[0].id !== profile.id) {
          await client.query(
            `update profiles set referred_by = $1 where id = $2`,
            [ref.rows[0].id, profile.id]
          )
          await client.query(
            `insert into referrals (referrer_id, referred_id) values ($1, $2) on conflict do nothing`,
            [ref.rows[0].id, profile.id]
          )
        }
      }

      return profile
    })

    await createSession(result.id, result.role)
  } catch (error) {
    if (authUserCreated && authUserId && admin) {
      await admin.auth.admin.deleteUser(authUserId).catch(() => {})
    }
    console.error('Registo web falhou:', error)
    return {
      success: false,
      message: 'Não foi possível concluir o registo. Tenta novamente.',
    }
  }

  redirect(redirectTo)
}

// ─────────────────────────────────────────────
// ENTRAR
// ─────────────────────────────────────────────
export async function loginAction(
  _prev: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const raw = {
    email: formData.get('email'),
    password: formData.get('password'),
  }

  const parsed = LoginSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      success: false,
      message: 'Dados inválidos.',
      errors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { email, password } = parsed.data

  const requestHeaders = await headers()
  const ip = (requestHeaders.get('x-forwarded-for') ?? '').split(',')[0]?.trim() || 'unknown'
  const since = new Date(Date.now() - 15 * 60 * 1000)

  const { rows: rateRows } = await db.query<{ email_ip: number; ip_total: number }>(
    `select
       count(*) filter (where lower(email) = lower($2) and ip = $3)::int as email_ip,
       count(*) filter (where ip = $3)::int as ip_total
     from login_attempts
     where success = false and created_at > $1`,
    [since, email, ip]
  )

  if (rateRows[0].email_ip >= 5 || rateRows[0].ip_total >= 20) {
    return { success: false, message: 'Demasiadas tentativas. Tenta novamente em 15 minutos.' }
  }

  const recordFailure = async () => {
    await db.query(
      `insert into login_attempts (email, ip, success) values ($1, $2, false)`,
      [email, ip]
    )
  }

  const isEmailLike = email.includes('@')
  const telefone = normalizarTelemovel(email)

  const { rows } = await db.query<{
    id: string
    role: Profile['role']
    password_hash: string
    is_active: boolean
    must_change_password: boolean | null
    mfa_required: boolean | null
  }>(
    `with candidates as (
       select p.id, p.role, p.is_active, up.password_hash,
              sp.must_change_password, sp.mfa_required,
               case
                 when lower(p.email) = lower($1) then 0
                 when p.phone_login = $3 then 1
                 when lower(p.full_name) = lower($1) then 2
                 when lower(split_part(p.email, '@', 1)) = lower($1) then 3
               end as priority
          from profiles p
          join user_passwords up on up.profile_id = p.id
          left join staff_profiles sp on sp.profile_id = p.id
         where lower(p.email) = lower($1)
            or p.phone_login = $3
            or ($2::boolean = false and (
                 lower(p.full_name) = lower($1)
                 or lower(split_part(p.email, '@', 1)) = lower($1)
               ))
      )

     select id, role, is_active, password_hash, must_change_password, mfa_required
       from candidates
      where priority is not null
      order by priority
      limit 1`,
    [email, isEmailLike, telefone]
  )

  if (rows.length === 0) {
    await recordFailure()
    return { success: false, message: 'E-mail, telemóvel ou palavra-passe incorrectos.' }
  }

  const user = rows[0]

  if (!user.is_active) {
    await recordFailure()
    return { success: false, message: 'Conta suspensa. Contacte o suporte.' }
  }

  const passwordMatch = await bcrypt.compare(password, user.password_hash)
  if (!passwordMatch) {
    await recordFailure()
    return { success: false, message: 'E-mail, telemóvel ou palavra-passe incorrectos.' }
  }

  await db.query(
    `insert into login_attempts (email, ip, success) values ($1, $2, true)`,
    [email, ip]
  )
  await db.query(
    `delete from login_attempts where lower(email) = lower($1) and ip = $2 and success = false`,
    [email, ip]
  )

  const redirectTo = (formData.get('redirectTo') as string) || ''
  await db.query('update staff_profiles set last_login_at = now() where profile_id = $1', [user.id])

  const isStaff = ['support', 'moderator', 'finance', 'admin', 'superadmin'].includes(user.role)
  await createSession(user.id, user.role, {
    // A verificação MFA ainda não está implementada no painel. Só exigimos o
    // ecrã de MFA às contas que tenham mfa_required=true na base de dados;
    // caso contrário o superadmin ficava preso num ecrã sem verificação.
    mfaRequired: Boolean(isStaff && user.mfa_required),
    mfaVerified: !isStaff || !user.mfa_required,
    mustChangePassword: Boolean(isStaff && user.must_change_password),
  })
  if (redirectTo && redirectTo.startsWith('/') && !redirectTo.startsWith('//')) redirect(redirectTo)
  if (user.role === 'superadmin') redirect('/superadmin')
  if (user.role === 'admin') redirect('/tickets')
  if (user.role === 'finance') redirect('/pagamentos')
  if (user.role === 'support' || user.role === 'moderator') redirect('/tickets')
  if (user.role === 'provider') redirect('/pro/trabalhos')
  redirect('/painel')
}

// ─────────────────────────────────────────────
// SAIR
// ─────────────────────────────────────────────
export async function logoutAction(): Promise<void> {
  await deleteSession()
  redirect('/entrar')
}

// ─────────────────────────────────────────────
// ACTUALIZAR PERFIL
// ─────────────────────────────────────────────
export async function updateProfileAction(
  _prev: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const session = await verifySession()

  const raw = {
    full_name: formData.get('full_name') ?? undefined,
    phone: formData.get('phone') ?? undefined,
    district_id: formData.get('district_id')
      ? Number(formData.get('district_id'))
      : undefined,
  }

  const parsed = UpdateProfileSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      success: false,
      message: 'Dados inválidos.',
      errors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { full_name, phone, district_id } = parsed.data

  await db.query(
    `update profiles set
       full_name   = coalesce($1, full_name),
       phone       = coalesce($2, phone),
       district_id = coalesce($3, district_id)
     where id = $4`,
    [full_name ?? null, phone ?? null, district_id ?? null, session.userId]
  )

  return { success: true, message: 'Perfil actualizado com sucesso.' }
}

// ─────────────────────────────────────────────
// ACTIVAR PERFIL PROFISSIONAL
// ─────────────────────────────────────────────
export async function activateProviderAction(
  _prev: ActionState | undefined,
  formData: FormData
): Promise<ActionState> {
  const session = await verifySession()

  const raw = {
    business_name: formData.get('business_name'),
    primary_category_id: Number(formData.get('primary_category_id')),
    district_id: Number(formData.get('district_id')),
    phone: formData.get('phone'),
  }

  const parsed = ActivateProviderSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      success: false,
      message: 'Dados inválidos.',
      errors: parsed.error.flatten().fieldErrors as Record<string, string[]>,
    }
  }

  const { business_name, primary_category_id, district_id, phone } = parsed.data

  // Gerar slug único
  const baseSlug = slugify(business_name)
  let slug = baseSlug
  let attempt = 0
  while (true) {
    const { rows } = await db.query(
      'select 1 from provider_profiles where slug = $1',
      [slug]
    )
    if (rows.length === 0) break
    attempt++
    slug = `${baseSlug}-${attempt}`
  }

  await db.transaction(async (client) => {
    // Garantir que o telefone está no perfil
    await client.query(
      `update profiles set phone = $1, role = 'provider' where id = $2`,
      [phone, session.userId]
    )

    await client.query(
      `insert into provider_profiles
         (profile_id, slug, business_name, primary_category_id, district_id)
       values ($1, $2, $3, $4, $5)
       on conflict (profile_id) do nothing`,
      [session.userId, slug, business_name, primary_category_id, district_id]
    )

    await client.query(
      `insert into provider_categories (provider_id, category_id)
       values ($1, $2) on conflict do nothing`,
      [session.userId, primary_category_id]
    )
  })

  await createSession(session.userId, 'provider')
  redirect('/pro/perfil')
}
