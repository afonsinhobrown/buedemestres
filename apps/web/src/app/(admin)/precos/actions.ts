'use server'

import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { revalidatePath } from 'next/cache'

async function requireAdmin() {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) {
    throw new Error('Sem permissão')
  }
  return session
}

function numero(formData: FormData, campo: string, obrigatorio = true): number | null {
  const bruto = String(formData.get(campo) ?? '').trim()
  if (!bruto) return obrigatorio ? null : null
  const valor = Number(bruto)
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`Valor inválido em ${campo}.`)
  return valor
}

function texto(formData: FormData, campo: string): string {
  return String(formData.get(campo) ?? '').trim()
}

function slugify(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

async function auditar(actorId: string | undefined, action: string, entity: string, entityId: string, meta: unknown) {
  await db.query(
    `insert into audit_logs(actor_id, action, entity, entity_id, meta, created_at)
     values (nullif($1, '')::uuid, $2, $3, $4, $5::jsonb, now())`,
    [actorId || null, action, entity, entityId, JSON.stringify(meta)]
  )
}

function revalidar() {
  revalidatePath('/precos')
  revalidatePath('/configuracoes')
}

export async function saveTravelRule(formData: FormData) {
  try {
    const session = await requireAdmin()
    const id = texto(formData, 'id')
    if (!id) return { error: 'Regra de deslocação não encontrada.' }

    const baseFee = numero(formData, 'base_fee')
    const perKm = numero(formData, 'per_km')
    const includedKm = numero(formData, 'included_km')
    const minFee = numero(formData, 'min_fee')
    const maxFee = numero(formData, 'max_fee')
    const roadFactor = numero(formData, 'road_factor')
    const priority = Number(texto(formData, 'priority') || '0')

    if ([baseFee, perKm, includedKm, minFee, maxFee, roadFactor].some((v) => v === null)) {
      return { error: 'Preenche todos os valores da deslocação.' }
    }
    if ((minFee as number) > (maxFee as number)) {
      return { error: 'O mínimo não pode ser maior que o máximo.' }
    }
    if ((roadFactor as number) <= 0) {
      return { error: 'O fator de estrada tem de ser maior que zero.' }
    }

    await db.query(
      `update pricing_rules
          set base_fee = $2, per_km = $3, included_km = $4, min_fee = $5,
              max_fee = $6, road_factor = $7, priority = $8
        where id = $1`,
      [id, baseFee, perKm, includedKm, minFee, maxFee, roadFactor, Number.isFinite(priority) ? priority : 0]
    )
    await auditar(session.userId, 'update', 'pricing_rules', id, {
      base_fee: baseFee, per_km: perKm, included_km: includedKm,
      min_fee: minFee, max_fee: maxFee, road_factor: roadFactor,
    })
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar a deslocação.' }
  }
}

export async function saveCatalogPrice(formData: FormData) {
  try {
    const session = await requireAdmin()
    const id = texto(formData, 'id')
    const name = texto(formData, 'name')
    const pricingMode = texto(formData, 'pricing_mode')
    if (!id) return { error: 'Serviço inválido.' }
    if (!name) return { error: 'O nome do serviço é obrigatório.' }
    if (!['fixed', 'quote', 'hourly', 'hybrid'].includes(pricingMode)) {
      return { error: 'Modo de preço inválido.' }
    }

    const fixed = numero(formData, 'fixed_labor_amount', false)
    const min = numero(formData, 'min_labor', false)
    const max = numero(formData, 'max_labor', false)
    if (min !== null && max !== null && min > max) {
      return { error: 'O preço mínimo não pode ser maior que o máximo.' }
    }

    await db.query(
      `update service_catalog
          set name = $2, pricing_mode = $3, fixed_labor_amount = $4,
              min_labor = $5, max_labor = $6, active = $7
        where id = $1`,
      [id, name, pricingMode, fixed, min, max, String(formData.get('active') || '') === 'on']
    )
    await auditar(session.userId, 'update', 'service_catalog', id, {
      name, pricing_mode: pricingMode, fixed_labor_amount: fixed, min_labor: min, max_labor: max,
    })
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar o serviço.' }
  }
}

export async function saveFault(formData: FormData) {
  try {
    const session = await requireAdmin()
    const categoryId = Number(texto(formData, 'category_id'))
    const label = texto(formData, 'label')
    const price = numero(formData, 'price')
    const sortOrder = Number(texto(formData, 'sort_order') || '0')

    if (!Number.isInteger(categoryId) || categoryId <= 0) return { error: 'Categoria inválida.' }
    if (!label) return { error: 'A avaria precisa de nome.' }
    if (price === null) return { error: 'Preço inválido.' }

    const id = texto(formData, 'id')
    const slug = texto(formData, 'slug') || slugify(label)
    if (!slug) return { error: 'Não foi possível gerar o identificador da avaria.' }

    const { rows } = await db.query<{ id: string }>(
      `insert into service_faults (id, category_id, slug, label, price, active, sort_order, updated_at)
       values (coalesce(nullif($1, '')::uuid, gen_random_uuid()), $2, $3, $4, $5, $6, $7, now())
       on conflict (category_id, slug) do update
         set label = excluded.label,
             price = excluded.price,
             active = excluded.active,
             sort_order = excluded.sort_order,
             updated_at = now()
       returning id`,
      [id, categoryId, slug, label, price, String(formData.get('active') || '') === 'on', Number.isFinite(sortOrder) ? sortOrder : 0]
    )

    await auditar(session.userId, id ? 'update' : 'create', 'service_faults', rows[0]?.id || slug, {
      category_id: categoryId, label, price,
    })
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar a avaria.' }
  }
}

export async function deleteFault(id: string, _formData: FormData) {
  try {
    const session = await requireAdmin()
    if (!id) return { error: 'Avaria inválida.' }
    await db.query('delete from service_faults where id = $1', [id])
    await auditar(session.userId, 'delete', 'service_faults', id, {})
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao eliminar a avaria.' }
  }
}
