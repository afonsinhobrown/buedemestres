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
  if (!bruto) return null
  const valor = Number(bruto)
  if (!Number.isFinite(valor) || valor < 0) throw new Error(`Valor inválido em ${campo}.`)
  return obrigatorio && valor <= 0 ? null : valor
}

function texto(formData: FormData, campo: string): string {
  return String(formData.get(campo) ?? '').trim()
}

function inteiro(formData: FormData, campo: string, obrigatorio = true): number | null {
  const bruto = texto(formData, campo)
  if (!bruto) return obrigatorio ? null : 0
  const valor = Number(bruto)
  if (!Number.isInteger(valor) || valor < 0) throw new Error(`Valor inválido em ${campo}.`)
  return valor
}

function slugify(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

const UUID_VAZIO = '00000000-0000-0000-0000-000000000000'

function ehUuid(valor: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(valor)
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

/**
 * Cria ou edita um serviço do catálogo. O valor vem sempre de uma tabela —
 * nunca de texto livre no pedido.
 */
export async function saveCatalogService(formData: FormData) {
  try {
    const session = await requireAdmin()
    const id = texto(formData, 'id')
    const name = texto(formData, 'name')
    const categoryId = inteiro(formData, 'category_id')
    const slug = texto(formData, 'slug') || slugify(name)
    const pricingMode = texto(formData, 'pricing_mode')
    const fulfillmentMode = texto(formData, 'fulfillment_mode') || 'on_site'
    const fixed = numero(formData, 'fixed_labor_amount', false)
    const min = numero(formData, 'min_labor', false)
    const max = numero(formData, 'max_labor', false)
    const durationMin = inteiro(formData, 'duration_min', false)
    const sortOrder = inteiro(formData, 'sort_order', false)

    if (!name) return { error: 'O nome do serviço é obrigatório.' }
    if (!categoryId || categoryId <= 0) return { error: 'Categoria inválida.' }
    if (!slug) return { error: 'Não foi possível gerar o identificador do serviço.' }
    if (!['fixed', 'quote', 'hourly', 'hybrid'].includes(pricingMode)) {
      return { error: 'Modo de preço inválido.' }
    }
    if (!['on_site', 'remote', 'pickup', 'delivery'].includes(fulfillmentMode)) {
      return { error: 'Modo de entrega inválido.' }
    }
    if (min !== null && max !== null && min > max) {
      return { error: 'O preço mínimo não pode ser maior que o máximo.' }
    }
    if (id && !ehUuid(id)) return { error: 'Serviço inválido.' }

    const { rows: duplicado } = await db.query<{ id: string }>(
      `select id from service_catalog
        where slug = $1 and ($2::uuid is null or id <> $2::uuid)
        limit 1`,
      [slug, id || null]
    )
    if (duplicado.length > 0) {
      return { error: 'Já existe outro serviço com esse identificador. Usa outro nome.' }
    }

    const valores = [
      categoryId, slug, name, texto(formData, 'description') || null, pricingMode,
      fixed, min, max, durationMin || 0,
      String(formData.get('parts_included') || '') === 'on',
      fulfillmentMode, String(formData.get('active') || '') === 'on', sortOrder || 0,
    ]

    let finalId = id
    if (id) {
      await db.query(
        `update service_catalog
            set category_id = $2, slug = $3, name = $4, description = $5,
                pricing_mode = $6, fixed_labor_amount = $7, min_labor = $8,
                max_labor = $9, duration_min = $10, parts_included = $11,
                fulfillment_mode = $12, active = $13, sort_order = $14
          where id = $1`,
        [id, ...valores]
      )
    } else {
      const { rows } = await db.query<{ id: string }>(
        `insert into service_catalog(
           id, category_id, slug, name, description, pricing_mode,
           fixed_labor_amount, min_labor, max_labor, duration_min,
           parts_included, fulfillment_mode, active, sort_order
         )
         values (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
         returning id`,
        valores
      )
      finalId = rows[0]?.id
    }

    await auditar(session.userId, id ? 'update' : 'create', 'service_catalog', finalId || slug, {
      category_id: categoryId, name, slug, pricing_mode: pricingMode,
      fixed_labor_amount: fixed, min_labor: min, max_labor: max, active: valores[11],
    })
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar o serviço.' }
  }
}

/** Mantém compatibilidade com o formulário antigo de preços do catálogo. */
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

/** Desactiva um serviço em vez de apagar o histórico de pedidos/jobs. */
export async function deleteCatalogService(id: string, _formData: FormData) {
  try {
    const session = await requireAdmin()
    if (!id || !ehUuid(id)) return { error: 'Serviço inválido.' }
    await db.query('update service_catalog set active = false where id = $1', [id])
    await auditar(session.userId, 'deactivate', 'service_catalog', id, {})
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao desactivar o serviço.' }
  }
}

/**
 * Regra de preço fixo por área. O âmbito pode ser global, categoria,
 * distrito (área), serviço ou área+serviço/categoria.
 */
export async function saveServicePriceRule(formData: FormData) {
  try {
    const session = await requireAdmin()
    const id = texto(formData, 'id')
    const scope = texto(formData, 'scope')
    const fixedAmount = numero(formData, 'fixed_amount')
    const priority = inteiro(formData, 'priority', false)

    if (!['global', 'category', 'district', 'catalog'].includes(scope)) {
      return { error: 'Âmbito da regra inválido.' }
    }
    if (fixedAmount === null) return { error: 'Preço fixo inválido.' }
    if (id && !ehUuid(id)) return { error: 'Regra inválida.' }

    let categoryId: number | null = null
    let districtId: number | null = null
    let catalogId: string | null = null

    if (scope === 'category') {
      categoryId = inteiro(formData, 'category_id')
      if (!categoryId || categoryId <= 0) return { error: 'Selecciona a categoria da regra.' }
    } else if (scope === 'district') {
      districtId = inteiro(formData, 'district_id')
      if (!districtId || districtId <= 0) return { error: 'Selecciona a área (distrito) da regra.' }
      const rawCategory = texto(formData, 'category_id')
      if (rawCategory) categoryId = inteiro(formData, 'category_id', false)
      const rawCatalog = texto(formData, 'catalog_id')
      if (rawCatalog) {
        if (!ehUuid(rawCatalog)) return { error: 'Serviço inválido na regra.' }
        catalogId = rawCatalog
      }
    } else if (scope === 'catalog') {
      catalogId = texto(formData, 'catalog_id')
      if (!ehUuid(catalogId)) return { error: 'Selecciona o serviço da regra.' }
    }

    const { rows: duplicado } = await db.query<{ id: string }>(
      `select id from pricing_rules
        where kind = 'service'
          and scope = $1
          and coalesce(category_id, -1) = $2
          and coalesce(district_id, -1) = $3
          and coalesce(catalog_id, $5::uuid) = $4
          and ($6::uuid is null or id <> $6::uuid)
        limit 1`,
      [scope, categoryId ?? -1, districtId ?? -1, catalogId ?? UUID_VAZIO, UUID_VAZIO, id || null]
    )
    if (duplicado.length > 0) {
      return { error: 'Já existe uma regra igual para esse âmbito.' }
    }

    const brutoInicio = texto(formData, 'effective_from')
    const inicio = brutoInicio ? new Date(brutoInicio) : new Date()
    if (Number.isNaN(inicio.getTime())) return { error: 'Data de início inválida.' }

    const metadados = {
      scope, category_id: categoryId, district_id: districtId, catalog_id: catalogId,
      fixed_amount: fixedAmount,
    }

    if (id) {
      await db.query(
        `update pricing_rules
            set kind = 'service', scope = $2, category_id = $3, district_id = $4,
                catalog_id = $5, fixed_amount = $6, priority = $7, active = $8,
                effective_from = $9
          where id = $1 and kind = 'service'`,
        [id, scope, categoryId, districtId, catalogId, fixedAmount, priority || 0,
         String(formData.get('active') || '') === 'on', inicio.toISOString()]
      )
      await auditar(session.userId, 'update', 'service_price_rules', id, metadados)
    } else {
      const { rows } = await db.query<{ id: string }>(
        `insert into pricing_rules(
           scope, kind, category_id, district_id, catalog_id, fixed_amount,
           base_fee, per_km, included_km, min_fee, max_fee, road_factor,
           multiplier, priority, active, effective_from
         )
         values ($1, 'service', $2, $3, $4, $5, 0, 0, 0, 0, 0, 1, 1, $6, $7, $8)
         returning id`,
        [scope, categoryId, districtId, catalogId, fixedAmount, priority || 0,
         String(formData.get('active') || '') === 'on', inicio.toISOString()]
      )
      await auditar(session.userId, 'create', 'service_price_rules', rows[0]?.id || '', metadados)
    }

    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar a regra de preço.' }
  }
}

export async function deleteServicePriceRule(id: string, _formData: FormData) {
  try {
    const session = await requireAdmin()
    if (!id || !ehUuid(id)) return { error: 'Regra inválida.' }
    await db.query(`delete from pricing_rules where id = $1 and kind = 'service'`, [id])
    await auditar(session.userId, 'delete', 'service_price_rules', id, {})
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao eliminar a regra de preço.' }
  }
}

export async function saveFault(formData: FormData) {
  try {
    const session = await requireAdmin()
    const categoryId = inteiro(formData, 'category_id')
    const label = texto(formData, 'label')
    const price = numero(formData, 'price')
    const sortOrder = inteiro(formData, 'sort_order', false)

    if (!categoryId || categoryId <= 0) return { error: 'Categoria inválida.' }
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
      [id, categoryId, slug, label, price, String(formData.get('active') || '') === 'on', sortOrder || 0]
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

/** Multiplicador aplicado ao serviço em pedidos SOS e "hoje". */
export async function saveUrgencyRule(formData: FormData) {
  try {
    const session = await requireAdmin()
    const id = texto(formData, 'id')
    const level = texto(formData, 'urgency_level')
    if (!id || !ehUuid(id)) return { error: 'Regra de urgência inválida.' }
    if (!['sos', 'today'].includes(level)) return { error: 'Nível de urgência inválido.' }

    const multiplier = Number(texto(formData, 'multiplier'))
    if (!Number.isFinite(multiplier) || multiplier < 1 || multiplier > 3) {
      return { error: 'O multiplicador deve estar entre 1 e 3.' }
    }

    await db.query(
      `update pricing_rules
          set urgency_level = $2, multiplier = $3, active = $4
        where id = $1 and kind = 'urgency'`,
      [id, level, multiplier, String(formData.get('active') || '') === 'on']
    )
    await auditar(session.userId, 'update', 'urgency_rules', id, {
      urgency_level: level, multiplier,
    })
    revalidar()
    return { success: true }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Erro ao guardar a urgência.' }
  }
}
