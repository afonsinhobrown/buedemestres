import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { redirect } from 'next/navigation'
import { Toaster } from 'sonner'
import { VoltarDashboard } from '@/components/layout/VoltarDashboard'
import { contarSegmentos } from './actions'
import { PromocaoForm } from './PromocaoForm'
import { CampanhasManager } from './CampanhasManager'
import type { CampaignCategoryOption, CampaignTemplateRow } from '@/lib/campaigns'

export default async function PromocoesPage() {
  const session = await verifySession()
  if (!['superadmin', 'admin'].includes(session.role || '')) redirect('/entrar')

  const counts = await contarSegmentos()

  const [templatesRes, categoriesRes, campanhas] = await Promise.all([
    db.query<CampaignTemplateRow>(
      `SELECT t.id, t.name, t.audience, t.category_id, c.name AS category_name,
              t.target_gender, t.title, t.body, t.route, t.send_dow, t.send_hour, t.cooldown_hours,
              t.max_services, t.min_inactive_days, t.is_active,
              (SELECT COUNT(*)::int FROM public.campaign_recipients(t.id, false)) AS recipients_count,
              (SELECT COUNT(*)::int FROM public.campaign_recipients(t.id, true)) AS recipients_force_count
         FROM campaign_templates t
         LEFT JOIN categories c ON c.id = t.category_id
        ORDER BY t.is_active DESC, t.created_at DESC`
    ),
    db.query<CampaignCategoryOption>(
      `SELECT c.id, c.name, p.name AS parent_name
         FROM categories c
         LEFT JOIN categories p ON p.id = c.parent_id
        WHERE c.is_active
        ORDER BY COALESCE(p.name, c.name), c.name`
    ),
    db.query(
      `SELECT a.id, a.meta, a.created_at, p.full_name AS autor
         FROM audit_logs a
         LEFT JOIN profiles p ON p.id = a.actor_id
        WHERE a.action IN ('send_promotion', 'send_campaign_template')
        ORDER BY a.created_at DESC
        LIMIT 10`
    ),
  ])

  const cards = [
    { key: 'clientes_ativos', label: 'Clientes ativos' },
    { key: 'clientes_inativos', label: 'Clientes inativos' },
    { key: 'clientes_recorrentes', label: 'Clientes recorrentes' },
    { key: 'mestres_ativos', label: 'Mestres ativos' },
    { key: 'mestres_inativos', label: 'Mestres inativos' },
    { key: 'mestres_poucos_servicos', label: 'Mestres poucos serviços' },
    { key: 'mestres_sem_plano', label: 'Mestres sem plano' },
  ]

  return (
    <div className="p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">
      <Toaster position="top-right" richColors />
      <div className="mb-4">
        <VoltarDashboard />
      </div>

      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900">Promoções & Propostas Comerciais</h1>
        <p className="text-gray-500">
          Propostas editáveis enviadas automaticamente por notificação/push (plano para mestres;
          serviços e novidades para clientes). O cron corre a cada hora na hora de Maputo definida
          em cada proposta.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3 mb-8">
        {cards.map((c) => (
          <div key={c.key} className="bg-white border border-gray-100 rounded-xl p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase text-gray-500">{c.label}</p>
            <p className="text-2xl font-black text-gray-900 mt-1">{counts[c.key] || 0}</p>
          </div>
        ))}
      </div>

      <section className="mb-10">
        <h2 className="text-xl font-bold text-gray-900 mb-1">Propostas automáticas (editáveis)</h2>
        <p className="text-sm text-gray-500 mb-4">
          Escolhe o público-alvo (perfil de mestres ou clientes), categoria, texto, dia e hora.
          Podes adicionar novas, editar, desativar ou enviar agora.
        </p>
        <CampanhasManager
          templates={templatesRes.rows}
          categories={categoriesRes.rows}
        />
      </section>

      <section>
        <h2 className="text-xl font-bold text-gray-900 mb-1">Envio manual rápido (promoção)</h2>
        <p className="text-sm text-gray-500 mb-4">
          Envia uma promoção pontual para um segmento (sem agenda).
        </p>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-3">
            <PromocaoForm counts={counts} />
          </div>

          <section className="lg:col-span-2 bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h3 className="text-lg font-bold text-gray-900 mb-4">Campanhas enviadas</h3>
            <div className="space-y-4">
              {campanhas.rows.map((c) => {
                const meta = c.meta || {}
                return (
                  <div key={c.id} className="border-b border-gray-100 pb-3 last:border-0 last:pb-0">
                    <p className="font-semibold text-gray-900 text-sm">
                      {meta.title || meta.name || 'Campanha'}
                    </p>
                    <p className="text-xs text-gray-500">
                      {meta.segment || meta.audience || 'segmento'} · {meta.total ?? 0} destinatários
                      {meta.promo_code ? ` · ${meta.promo_code} (${meta.discount_pct}%)` : ''}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
                      {c.autor || '—'} · {new Date(c.created_at).toLocaleString('pt-MZ')}
                    </p>
                  </div>
                )
              })}
              {campanhas.rows.length === 0 && (
                <p className="text-sm text-gray-400">Ainda não foram enviadas campanhas.</p>
              )}
            </div>
          </section>
        </div>
      </section>
    </div>
  )
}
