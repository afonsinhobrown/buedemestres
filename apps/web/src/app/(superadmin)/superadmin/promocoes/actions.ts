'use server'

import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { revalidatePath } from 'next/cache'
import { CAMPAIGN_AUDIENCE_VALUES } from '@/lib/campaigns'

const SEGMENTS = [
  'clientes_ativos',
  'clientes_inativos',
  'clientes_recorrentes',
  'mestres_ativos',
  'mestres_inativos',
  'mestres_poucos_servicos',
  'mestres_sem_plano',
] as const

type Segment = (typeof SEGMENTS)[number]

function segmentQuery(segment: Segment) {
  switch (segment) {
    case 'clientes_ativos':
      return `SELECT DISTINCT p.id FROM profiles p
              JOIN service_requests r ON r.client_id = p.id
              WHERE p.role = 'client' AND p.is_active AND r.created_at >= NOW() - INTERVAL '30 days'`
    case 'clientes_inativos':
      return `SELECT p.id FROM profiles p
              WHERE p.role = 'client' AND p.is_active
                AND NOT EXISTS (
                  SELECT 1 FROM service_requests r
                   WHERE r.client_id = p.id AND r.created_at >= NOW() - INTERVAL '30 days'
                )`
    case 'clientes_recorrentes':
      return `SELECT p.id FROM profiles p
              JOIN service_requests r ON r.client_id = p.id
              WHERE p.role = 'client' AND p.is_active
              GROUP BY p.id
              HAVING COUNT(r.id) >= 2`
    case 'mestres_ativos':
      return `SELECT DISTINCT p.id FROM profiles p
              JOIN jobs j ON j.provider_id = p.id
              WHERE p.role = 'provider' AND p.is_active AND j.status = 'completed'
                AND j.completed_at >= NOW() - INTERVAL '30 days'`
    case 'mestres_inativos':
      return `SELECT p.id FROM profiles p
              WHERE p.role = 'provider' AND p.is_active
                AND NOT EXISTS (
                  SELECT 1 FROM jobs j
                   WHERE j.provider_id = p.id AND j.status = 'completed'
                     AND j.completed_at >= NOW() - INTERVAL '30 days'
                )`
    case 'mestres_poucos_servicos':
      return `SELECT p.id FROM profiles p
              WHERE p.role = 'provider' AND p.is_active
                AND (SELECT COUNT(*) FROM jobs j WHERE j.provider_id = p.id AND j.status = 'completed') < 3`
    case 'mestres_sem_plano':
      return `SELECT p.id FROM profiles p
              WHERE p.role = 'provider' AND p.is_active
                AND NOT EXISTS (
                  SELECT 1 FROM subscriptions s
                    JOIN plans pl ON pl.id = s.plan_id
                   WHERE s.provider_id = p.id AND s.status = 'active'
                     AND s.ends_at > NOW() AND pl.is_active AND pl.price > 0
                )`
  }
}

async function requireStaff() {
  const session = await verifySession()
  if (!['superadmin', 'admin'].includes(session.role || '')) throw new Error('Sem permissão')
  return session
}

export async function contarSegmentos() {
  await requireStaff()
  const result: Record<string, number> = {}
  for (const segment of SEGMENTS) {
    const { rows } = await db.query(`SELECT COUNT(*)::int AS total FROM (${segmentQuery(segment)}) q`)
    result[segment] = rows[0]?.total || 0
  }
  return result
}

export async function enviarPromocao(formData: FormData) {
  try {
    const session = await requireStaff()

    const segment = String(formData.get('segment') || '') as Segment
    const title = String(formData.get('title') || '').trim()
    const body = String(formData.get('body') || '').trim()
    const promoCode = String(formData.get('promo_code') || '').trim().toUpperCase()
    const discount = Number(formData.get('discount_pct') || 0)

    if (!SEGMENTS.includes(segment)) return { error: 'Segmento inválido.' }
    if (!title || !body) return { error: 'Preenche o título e a mensagem.' }
    if (promoCode && (!Number.isFinite(discount) || discount <= 0 || discount > 100)) {
      return { error: 'Indica uma percentagem de desconto entre 1 e 100.' }
    }

    const meta = JSON.stringify({
      segment,
      promo_code: promoCode || null,
      discount_pct: promoCode ? discount : null,
    })

    const { rows } = await db.query<{ total: string }>(
      `WITH destinatarios AS (${segmentQuery(segment)}),
            inseridos AS (
              INSERT INTO notifications(profile_id, type, title, body, data)
              SELECT id, 'promocao', $1, $2, $3::jsonb FROM destinatarios
              RETURNING id
            )
       SELECT COUNT(*)::text AS total FROM inseridos`,
      [title, body, meta]
    )

    const total = Number(rows[0]?.total || 0)

    await db.query(
      `INSERT INTO audit_logs(actor_id, action, entity, meta)
       VALUES ($1, 'send_promotion', 'notifications', $2::jsonb)`,
      [session.userId, JSON.stringify({ segment, title, promo_code: promoCode || null, discount_pct: promoCode ? discount : null, total })]
    )

    revalidatePath('/superadmin/promocoes')
    return { success: true, total }
  } catch (error) {
    console.error(error)
    return { error: error instanceof Error ? error.message : 'Erro ao enviar promoção.' }
  }
}

export async function saveCampaignTemplate(formData: FormData) {
  try {
    const session = await requireStaff()

    const id = String(formData.get('id') || '').trim()
    const name = String(formData.get('name') || '').trim()
    const audience = String(formData.get('audience') || '').trim()
    const categoryRaw = String(formData.get('category_id') || '').trim()
    const categoryId = categoryRaw ? Number(categoryRaw) : null
    const targetGender = String(formData.get('target_gender') || '').trim()
    const title = String(formData.get('title') || '').trim()
    const body = String(formData.get('body') || '').trim()
    const route = String(formData.get('route') || '').trim() || null
    const sendDowRaw = String(formData.get('send_dow') || '').trim()
    const sendDow = sendDowRaw ? Number(sendDowRaw) : null
    const sendHour = Number(formData.get('send_hour') || 9)
    const cooldownHours = Number(formData.get('cooldown_hours') || 168)
    const maxServices = Number(formData.get('max_services') || 3)
    const minInactiveDays = Number(formData.get('min_inactive_days') || 30)
    const isActive = formData.get('is_active') === 'on' || formData.get('is_active') === 'true'

    if (!name) return { error: 'Indica um nome para a proposta.' }
    if (!CAMPAIGN_AUDIENCE_VALUES.includes(audience)) return { error: 'Público-alvo inválido.' }
    if (categoryId !== null && (!Number.isInteger(categoryId) || categoryId <= 0)) {
      return { error: 'Categoria inválida.' }
    }
    if (targetGender && !['masculino', 'feminino', 'outro'].includes(targetGender)) {
      return { error: 'Género inválido.' }
    }
    if (!title || !body) return { error: 'Preenche o título e o texto da proposta.' }
    if (route && !route.startsWith('/')) return { error: 'A rota deve começar por /.' }
    if (sendDow !== null && (!Number.isInteger(sendDow) || sendDow < 1 || sendDow > 7)) {
      return { error: 'Dia da semana inválido.' }
    }
    if (!Number.isInteger(sendHour) || sendHour < 0 || sendHour > 23) {
      return { error: 'Hora inválida (0-23).' }
    }
    if (!Number.isFinite(cooldownHours) || cooldownHours < 1) {
      return { error: 'Cooldown inválido.' }
    }
    if (!Number.isFinite(maxServices) || maxServices < 0) {
      return { error: 'Número máximo de serviços inválido.' }
    }
    if (!Number.isFinite(minInactiveDays) || minInactiveDays < 0) {
      return { error: 'Dias de inatividade inválidos.' }
    }

    const params = [
      name,
      audience,
      categoryId,
      targetGender || null,
      title,
      body,
      route,
      sendDow,
      Math.floor(sendHour),
      Math.floor(cooldownHours),
      Math.floor(maxServices),
      Math.floor(minInactiveDays),
      isActive,
    ]

    let templateId = id
    if (id) {
      const res = await db.query(
        `UPDATE campaign_templates
            SET name = $1, audience = $2, category_id = $3, target_gender = $4,
                title = $5, body = $6, route = $7, send_dow = $8, send_hour = $9,
                cooldown_hours = $10, max_services = $11, min_inactive_days = $12,
                is_active = $13, updated_at = now()
          WHERE id = $14
          RETURNING id`,
        [...params, id]
      )
      if (res.rowCount === 0) return { error: 'Proposta não encontrada.' }
    } else {
      const res = await db.query<{ id: string }>(
        `INSERT INTO campaign_templates
           (name, audience, category_id, target_gender, title, body, route,
            send_dow, send_hour, cooldown_hours, max_services, min_inactive_days,
            is_active, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
         RETURNING id`,
        [...params, session.userId]
      )
      templateId = res.rows[0]?.id || ''
    }

    await db.query(
      `INSERT INTO audit_logs(actor_id, action, entity, entity_id, meta)
       VALUES ($1, 'save_campaign_template', 'campaign_templates', $2, $3::jsonb)`,
      [session.userId, templateId, JSON.stringify({ name, audience, category_id: categoryId, target_gender: targetGender || null, title, send_dow: sendDow, send_hour: sendHour, is_active: isActive })]
    )

    revalidatePath('/superadmin/promocoes')
    return { success: true, id: templateId }
  } catch (error) {
    console.error(error)
    return { error: error instanceof Error ? error.message : 'Erro ao guardar proposta.' }
  }
}

export async function deleteCampaignTemplate(templateId: string) {
  try {
    const session = await requireStaff()
    if (!templateId) return { error: 'Proposta inválida.' }

    const res = await db.query(`DELETE FROM campaign_templates WHERE id = $1 RETURNING id`, [templateId])
    if (res.rowCount === 0) return { error: 'Proposta não encontrada.' }

    await db.query(
      `INSERT INTO audit_logs(actor_id, action, entity, entity_id, meta)
       VALUES ($1, 'delete_campaign_template', 'campaign_templates', $2, '{}'::jsonb)`,
      [session.userId, templateId]
    )

    revalidatePath('/superadmin/promocoes')
    return { success: true }
  } catch (error) {
    console.error(error)
    return { error: error instanceof Error ? error.message : 'Erro ao apagar proposta.' }
  }
}

export async function sendCampaignNow(templateId: string) {
  try {
    const session = await requireStaff()
    if (!templateId) return { error: 'Proposta inválida.' }

    const { rows } = await db.query<{ total: number }>(
      `SELECT public.dispatch_campaign_template($1, true)::int AS total`,
      [templateId]
    )
    const total = Number(rows[0]?.total || 0)

    await db.query(
      `INSERT INTO audit_logs(actor_id, action, entity, entity_id, meta)
       VALUES ($1, 'send_campaign_template', 'campaign_templates', $2, $3::jsonb)`,
      [session.userId, templateId, JSON.stringify({ total, force: true })]
    )

    revalidatePath('/superadmin/promocoes')
    return { success: true, total }
  } catch (error) {
    console.error(error)
    return { error: error instanceof Error ? error.message : 'Erro ao enviar proposta.' }
  }
}
