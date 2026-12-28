'use server'

import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { revalidatePath } from 'next/cache'
import { SETTING_FIELDS, canEditSettingGroup, updateSettings } from '@/lib/platform-settings'

async function requireAdmin() {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) {
    throw new Error('Sem permissão')
  }
  return session
}

/**
 * Taxas e regras financeiras são geridas no painel, sem deploy.
 * O admin pode alterar comissões, trial, multas, escrow e estornos;
 * a aprovação dos saques e a divisão entre sócios ficam restritas ao superadmin.
 */
export async function updateTaxas(formData: FormData) {
  try {
    const session = await requireAdmin()

    if (session.role !== 'superadmin') {
      const permitidas = new Set(
        SETTING_FIELDS.filter((campo) => canEditSettingGroup(campo.group, false)).map((campo) => campo.key)
      )
      const seguras = new FormData()
      for (const [chave, valor] of formData.entries()) {
        if (permitidas.has(chave)) seguras.append(chave, valor)
      }
      await updateSettings(seguras)
    } else {
      await updateSettings(formData)
    }

    revalidatePath('/configuracoes')
    revalidatePath('/superadmin/financeiro')
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar as taxas.' }
  }
}

export async function updateSandbox(formData: FormData) {
  try {
    await requireAdmin()
    const active = String(formData.get('active') || '') === 'on'
    const min = Number(formData.get('min') || 11)
    const max = Number(formData.get('max') || 11)
    if (!Number.isFinite(min) || !Number.isFinite(max) || min <= 0 || max < min) {
      return { error: 'Valores de sandbox inválidos.' }
    }
    await db.transaction(async (client) => {
      for (const [key, value] of [
        ['sandbox_mode', JSON.stringify(active)],
        ['sandbox_min_price', JSON.stringify(min)],
        ['sandbox_max_price', JSON.stringify(max)],
      ]) {
        await client.query(
          `insert into app_settings(key, value, updated_at) values ($1, $2::jsonb, now())
           on conflict (key) do update set value = excluded.value, updated_at = now()`,
          [key, value]
        )
      }
    })
    revalidatePath('/configuracoes')
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar.' }
  }
}

export async function updatePlan(formData: FormData) {
  try {
    await requireAdmin()
    const id = Number(formData.get('id'))
    if (!Number.isFinite(id)) return { error: 'Plano inválido.' }

    const name = String(formData.get('name') || '').trim()
    const price = Number(formData.get('price') || 0)
    const priorityMode = String(formData.get('priority_mode') || 'none')
    const priorityStart = String(formData.get('priority_start') || '08:00')
    const priorityEnd = String(formData.get('priority_end') || '20:00')
    const weekend = String(formData.get('weekend_priority') || '') === 'on'
    const recurring = String(formData.get('recurring_visibility') || '') === 'on'
    const ratingBoost = Number(formData.get('rating_boost') || 0)
    const active = String(formData.get('is_active') || '') === 'on'

    if (!name) return { error: 'Nome do plano em falta.' }
    if (!['none', 'weekend', 'weekdays', 'always'].includes(priorityMode)) {
      return { error: 'Prioridade inválida.' }
    }
    if (!Number.isFinite(price) || price < 0) return { error: 'Preço inválido.' }

    await db.query(
      `update plans
          set name = $2, price = $3,
              priority_hours = jsonb_build_object('mode', $4::text, 'start', $5::text, 'end', $6::text),
              weekend_priority = $7, recurring_visibility = $8, rating_boost = $9,
              is_active = $10
        where id = $1`,
      [id, name, price, priorityMode, priorityStart, priorityEnd, weekend, recurring, ratingBoost, active]
    )
    revalidatePath('/configuracoes')
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar plano.' }
  }
}

export async function createPlan(formData: FormData) {
  try {
    await requireAdmin()
    const code = String(formData.get('code') || '').trim().toLowerCase().replace(/\s+/g, '_')
    const name = String(formData.get('name') || '').trim()
    const price = Number(formData.get('price') || 0)
    const durationDays = Number(formData.get('duration_days') || 30)
    const maxServices = Number(formData.get('max_services') || 5)
    const audience = String(formData.get('audience') || 'individual')
    const badge = String(formData.get('badge') || '').trim() || null
    const sortOrder = Number(formData.get('sort_order') || 0)

    if (!code || !/^[a-z0-9_]+$/.test(code)) {
      return { error: 'Código inválido (apenas letras minúsculas, números e _).' }
    }
    if (!name) return { error: 'Nome do plano em falta.' }
    if (!Number.isFinite(price) || price < 0) return { error: 'Preço inválido.' }
    if (!Number.isFinite(durationDays) || durationDays <= 0) return { error: 'Duração inválida.' }
    if (!Number.isFinite(maxServices) || maxServices < 0) return { error: 'Nº máximo de serviços inválido.' }
    if (!['individual', 'company'].includes(audience)) return { error: 'Público inválido.' }

    const exists = await db.query(`select 1 from plans where code = $1 limit 1`, [code])
    if (exists.rowCount && exists.rowCount > 0) {
      return { error: 'Já existe um plano com esse código.' }
    }

    await db.query(
      `insert into plans
         (code, name, price, duration_days, max_services, audience, badge, sort_order,
          priority_hours, weekend_priority, recurring_visibility, rating_boost, is_active)
       values ($1, $2, $3, $4, $5, $6, $7, $8,
               '{"mode":"none"}'::jsonb, false, false, 0, true)`,
      [code, name, price, Math.floor(durationDays), Math.floor(maxServices), audience, badge, Math.floor(sortOrder)]
    )
    revalidatePath('/configuracoes')
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao criar plano.' }
  }
}

export async function updateBoostPrice(formData: FormData) {
  try {
    await requireAdmin()
    const type = String(formData.get('type') || '').trim()
    const days = Number(formData.get('days') || 0)
    const price = Number(formData.get('price') || 0)
    if (!['featured', 'priority_search'].includes(type)) return { error: 'Tipo de destaque inválido.' }
    if (!Number.isFinite(days) || days <= 0) return { error: 'Dias inválidos.' }
    if (!Number.isFinite(price) || price < 0) return { error: 'Preço inválido.' }

    await db.query(
      `update boost_prices set price = $3 where type = $1::boost_type and days = $2`,
      [type, Math.floor(days), price]
    )
    revalidatePath('/configuracoes')
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar preço de destaque.' }
  }
}
