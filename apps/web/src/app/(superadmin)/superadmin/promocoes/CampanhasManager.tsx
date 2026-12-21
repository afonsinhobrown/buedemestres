'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import {
  CAMPAIGN_AUDIENCES,
  GENDER_OPTIONS,
  WEEKDAY_OPTIONS,
  type CampaignCategoryOption,
  type CampaignTemplateRow,
} from '@/lib/campaigns'
import { deleteCampaignTemplate, saveCampaignTemplate, sendCampaignNow } from './actions'

type FormProps = {
  template?: CampaignTemplateRow
  categories: CampaignCategoryOption[]
}

function TemplateForm({ template, categories }: FormProps) {
  const router = useRouter()
  const [busy, setBusy] = useState<string | null>(null)

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy('save')
    const fd = new FormData(e.currentTarget)
    const res = await saveCampaignTemplate(fd)
    setBusy(null)
    if (res.error) {
      toast.error(res.error)
      return
    }
    toast.success(template ? 'Proposta actualizada.' : 'Proposta criada.')
    if (!template) e.currentTarget.reset()
    router.refresh()
  }

  async function onSend() {
    if (!template) return
    if (!window.confirm(`Enviar "${template.name}" agora para ${template.recipients_force_count} destinatário(s)?`)) return
    setBusy('send')
    const res = await sendCampaignNow(template.id)
    setBusy(null)
    if (res.error) toast.error(res.error)
    else {
      toast.success(`Enviada para ${res.total ?? 0} destinatário(s).`)
      router.refresh()
    }
  }

  async function onDelete() {
    if (!template) return
    if (!window.confirm(`Apagar a proposta "${template.name}"?`)) return
    setBusy('delete')
    const res = await deleteCampaignTemplate(template.id)
    setBusy(null)
    if (res.error) toast.error(res.error)
    else {
      toast.success('Proposta apagada.')
      router.refresh()
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm space-y-4"
    >
      <input type="hidden" name="id" value={template?.id || ''} />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Nome interno</span>
          <input
            name="name"
            defaultValue={template?.name || ''}
            required
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
            placeholder="Ex.: Plano para mestres sem plano"
          />
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Quem deve receber (público-alvo)</span>
          <select
            name="audience"
            defaultValue={template?.audience || 'mestres_sem_plano'}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          >
            {CAMPAIGN_AUDIENCES.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Categoria (opcional)</span>
          <select
            name="category_id"
            defaultValue={template?.category_id ? String(template.category_id) : ''}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          >
            <option value="">Todas as categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.parent_name ? `${c.parent_name} › ${c.name}` : c.name}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Género (opcional)</span>
          <select
            name="target_gender"
            defaultValue={template?.target_gender || ''}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          >
            {GENDER_OPTIONS.map((g) => (
              <option key={g.value} value={g.value}>
                {g.label}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Rota na app (link)</span>
          <input
            name="route"
            defaultValue={template?.route || '/'}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
            placeholder="/planos, /pesquisar ou app_update"
          />
          <span className="block text-[11px] text-gray-500 mt-1">
            Usa <code>app_update</code> para avisar de um novo build (abre a Play Store certa
            para cliente/mestre). “Enviar agora” funciona mesmo com a proposta inativa.
          </span>
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Dias sem atividade</span>
          <input
            type="number"
            min={0}
            name="min_inactive_days"
            defaultValue={template?.min_inactive_days ?? 30}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />
        </label>
      </div>

      <label className="block text-sm text-gray-700">
        <span className="block font-semibold mb-1">Título da notificação</span>
        <input
          name="title"
          defaultValue={template?.title || ''}
          required
          maxLength={80}
          className="w-full rounded-lg border border-gray-300 px-3 py-2"
        />
      </label>

      <label className="block text-sm text-gray-700">
        <span className="block font-semibold mb-1">Mensagem (push + notificação)</span>
        <textarea
          name="body"
          defaultValue={template?.body || ''}
          required
          maxLength={300}
          rows={3}
          className="w-full rounded-lg border border-gray-300 px-3 py-2"
        />
        <span className="block text-xs text-gray-500 mt-1">
          Podes usar <code>{'{online}'}</code> (nº de mestres livres online na categoria) e{' '}
          <code>{'{category}'}</code> (nome da categoria). Se não houver mestres online, não é enviada.
        </span>
      </label>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Dia de envio</span>
          <select
            name="send_dow"
            defaultValue={template?.send_dow ? String(template.send_dow) : ''}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          >
            {WEEKDAY_OPTIONS.map((d) => (
              <option key={d.value} value={d.value}>
                {d.label}
              </option>
            ))}
          </select>
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Hora (Maputo)</span>
          <input
            type="number"
            min={0}
            max={23}
            name="send_hour"
            defaultValue={template?.send_hour ?? 9}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Cooldown (horas)</span>
          <input
            type="number"
            min={1}
            name="cooldown_hours"
            defaultValue={template?.cooldown_hours ?? 168}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />
        </label>

        <label className="text-sm text-gray-700">
          <span className="block font-semibold mb-1">Máx. serviços (poucos)</span>
          <input
            type="number"
            min={0}
            name="max_services"
            defaultValue={template?.max_services ?? 3}
            className="w-full rounded-lg border border-gray-300 px-3 py-2"
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-gray-700 pt-6">
          <input
            type="checkbox"
            name="is_active"
            defaultChecked={template ? template.is_active : true}
            className="h-4 w-4"
          />
          <span className="font-semibold">Ativa (envio automático)</span>
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="submit"
          disabled={busy !== null}
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-bold text-white hover:bg-black disabled:opacity-50"
        >
          {busy === 'save' ? 'A guardar...' : template ? 'Guardar alterações' : 'Criar proposta'}
        </button>

        {template && (
          <>
            <button
              type="button"
              onClick={onSend}
              disabled={busy !== null}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {busy === 'send' ? 'A enviar...' : 'Enviar agora'}
            </button>
            <button
              type="button"
              onClick={onDelete}
              disabled={busy !== null}
              className="rounded-lg bg-red-100 px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-200 disabled:opacity-50"
            >
              {busy === 'delete' ? 'A apagar...' : 'Apagar'}
            </button>
            <span className="text-xs text-gray-500">
              Elegíveis agora (sem cooldown): <strong>{template.recipients_count}</strong> · Com
              cooldown: <strong>{template.recipients_force_count}</strong>
            </span>
          </>
        )}
      </div>
    </form>
  )
}

export function CampanhasManager({
  templates,
  categories,
}: {
  templates: CampaignTemplateRow[]
  categories: CampaignCategoryOption[]
}) {
  return (
    <div className="space-y-4">
      <details className="rounded-2xl border border-dashed border-gray-300 bg-white p-5">
        <summary className="cursor-pointer text-sm font-bold text-gray-900">
          + Nova proposta comercial / campanha
        </summary>
        <div className="mt-4">
          <TemplateForm categories={categories} />
        </div>
      </details>

      {templates.length === 0 ? (
        <p className="text-sm text-gray-500">Ainda não existem propostas comerciais.</p>
      ) : (
        templates.map((t) => (
          <TemplateForm key={t.id} template={t} categories={categories} />
        ))
      )}
    </div>
  )
}
