'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { createPlan, updateBoostPrice, updatePlan, updateSandbox } from './actions'

export type Plan = {
  id: number
  code: string
  name: string
  price: number
  priority_hours: { mode?: string; start?: string; end?: string } | null
  weekend_priority: boolean
  recurring_visibility: boolean
  rating_boost: number
  is_active: boolean
  audience: string
  badge: string | null
  duration_days: number
  sort_order: number
}

export function ConfiguracoesForm({
  sandbox,
  plans,
  boostPrices,
}: {
  sandbox: { active: boolean; min: number; max: number }
  plans: Plan[]
  boostPrices: { type: string; days: number; price: number }[]
}) {
  const [active, setActive] = useState(sandbox.active)
  const [min, setMin] = useState(String(sandbox.min))
  const [max, setMax] = useState(String(sandbox.max))
  const [saving, setSaving] = useState(false)

  async function saveSandbox() {
    setSaving(true)
    const form = new FormData()
    if (active) form.set('active', 'on')
    form.set('min', min)
    form.set('max', max)
    const res = await updateSandbox(form)
    setSaving(false)
    if (res.error) toast.error(res.error)
    else toast.success('Modo sandbox atualizado.')
  }

  async function savePlan(formData: FormData) {
    const res = await updatePlan(formData)
    if (res.error) toast.error(res.error)
    else toast.success('Plano atualizado.')
  }

  async function novaPlan(formData: FormData) {
    const res = await createPlan(formData)
    if (res.error) toast.error(res.error)
    else toast.success('Plano criado.')
  }

  async function saveBoostPrice(formData: FormData) {
    const res = await updateBoostPrice(formData)
    if (res.error) toast.error(res.error)
    else toast.success('Preço do destaque atualizado.')
  }

  return (
    <div className="space-y-8">
      <section className="bg-white border rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-2">Modo Sandbox</h2>
        <p className="text-sm text-gray-500 mb-4">
          Quando ativo, todos os serviços são limitados ao intervalo definido (por defeito 1–10 MT).
        </p>
        <label className="flex items-center gap-3 mb-4">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="w-5 h-5" />
          <span className="font-semibold text-gray-800">Modo sandbox ativo</span>
        </label>
        <div className="flex gap-4 mb-4">
          <div>
            <label className="text-sm text-gray-500">Preço mínimo (MT)</label>
            <input value={min} onChange={(e) => setMin(e.target.value)} type="number" className="block mt-1 border rounded-lg p-2" />
          </div>
          <div>
            <label className="text-sm text-gray-500">Preço máximo (MT)</label>
            <input value={max} onChange={(e) => setMax(e.target.value)} type="number" className="block mt-1 border rounded-lg p-2" />
          </div>
        </div>
        <button onClick={saveSandbox} disabled={saving} className="bg-gray-900 text-white px-5 py-2 rounded-lg font-bold disabled:opacity-50">
          Guardar sandbox
        </button>
      </section>

      <section className="bg-white border rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-4">Planos</h2>
        <div className="space-y-6">
          {plans.map((plan) => (
            <form key={plan.id} action={savePlan} className="border rounded-xl p-4">
              <input type="hidden" name="id" value={plan.id} />
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <span className="font-mono text-xs bg-gray-100 px-2 py-1 rounded">{plan.code}</span>
                <span className="text-xs text-gray-500">{plan.audience === 'company' ? 'Empresa' : 'Individual'} · {plan.duration_days} dias</span>
                {plan.badge && <span className="text-xs bg-amber-100 text-amber-800 px-2 py-1 rounded font-bold">{plan.badge}</span>}
                {!plan.is_active && <span className="text-xs bg-red-100 text-red-700 px-2 py-1 rounded font-bold">Inativo</span>}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                <label className="text-sm text-gray-600">
                  Nome
                  <input name="name" defaultValue={plan.name} className="block w-full mt-1 border rounded-lg p-2" />
                </label>
                <label className="text-sm text-gray-600">
                  Preço
                  <input name="price" type="number" defaultValue={plan.price} className="block w-full mt-1 border rounded-lg p-2" />
                </label>
                <label className="text-sm text-gray-600">
                  Prioridade
                  <select
                    name="priority_mode"
                    defaultValue={plan.priority_hours?.mode || 'none'}
                    className="block w-full mt-1 border rounded-lg p-2"
                  >
                    <option value="none">Sem prioridade</option>
                    <option value="weekend">Fins de semana</option>
                    <option value="weekdays">Dias úteis</option>
                    <option value="always">Sempre</option>
                  </select>
                </label>
                <label className="text-sm text-gray-600">
                  Início
                  <input name="priority_start" type="time" defaultValue={plan.priority_hours?.start || '08:00'} className="block w-full mt-1 border rounded-lg p-2" />
                </label>
                <label className="text-sm text-gray-600">
                  Fim
                  <input name="priority_end" type="time" defaultValue={plan.priority_hours?.end || '20:00'} className="block w-full mt-1 border rounded-lg p-2" />
                </label>
                <label className="text-sm text-gray-600">
                  Pontuação
                  <input name="rating_boost" type="number" step="0.01" defaultValue={plan.rating_boost} className="block w-full mt-1 border rounded-lg p-2" />
                </label>
                <div className="flex flex-col gap-2 pt-5">
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input name="weekend_priority" type="checkbox" defaultChecked={plan.weekend_priority} className="w-4 h-4" />
                    Fim de semana
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input name="recurring_visibility" type="checkbox" defaultChecked={plan.recurring_visibility} className="w-4 h-4" />
                    Recorrentes
                  </label>
                  <label className="flex items-center gap-2 text-sm text-gray-700">
                    <input name="is_active" type="checkbox" defaultChecked={plan.is_active} className="w-4 h-4" />
                    Plano ativo
                  </label>
                </div>
              </div>
              <button className="mt-4 bg-blue-600 text-white px-4 py-2 rounded-lg font-bold text-sm">Guardar plano</button>
            </form>
          ))}
        </div>

        <form action={novaPlan} className="mt-6 border border-dashed rounded-xl p-4">
          <h3 className="font-bold text-gray-900 mb-3">+ Criar novo plano</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <label className="text-sm text-gray-600">
              Código
              <input name="code" placeholder="ex: premium_plus" required className="block w-full mt-1 border rounded-lg p-2" />
            </label>
            <label className="text-sm text-gray-600">
              Nome
              <input name="name" required className="block w-full mt-1 border rounded-lg p-2" />
            </label>
            <label className="text-sm text-gray-600">
              Preço (MT)
              <input name="price" type="number" step="0.01" min="0" required className="block w-full mt-1 border rounded-lg p-2" />
            </label>
            <label className="text-sm text-gray-600">
              Duração (dias)
              <input name="duration_days" type="number" min="1" defaultValue={30} className="block w-full mt-1 border rounded-lg p-2" />
            </label>
            <label className="text-sm text-gray-600">
              Máx. serviços
              <input name="max_services" type="number" min="0" defaultValue={5} className="block w-full mt-1 border rounded-lg p-2" />
            </label>
            <label className="text-sm text-gray-600">
              Público
              <select name="audience" defaultValue="individual" className="block w-full mt-1 border rounded-lg p-2">
                <option value="individual">Individual</option>
                <option value="company">Empresa</option>
              </select>
            </label>
            <label className="text-sm text-gray-600">
              Etiqueta (opcional)
              <input name="badge" className="block w-full mt-1 border rounded-lg p-2" />
            </label>
            <label className="text-sm text-gray-600">
              Ordem
              <input name="sort_order" type="number" defaultValue={0} className="block w-full mt-1 border rounded-lg p-2" />
            </label>
          </div>
          <button className="mt-4 bg-gray-900 text-white px-4 py-2 rounded-lg font-bold text-sm">Criar plano</button>
        </form>
      </section>

      <section className="bg-white border rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-2">Preços dos destaques</h2>
        <p className="text-sm text-gray-500 mb-4">
          Valores cobrados do saldo do mestre ao ativar um destaque na pesquisa.
        </p>
        <div className="space-y-3">
          {boostPrices.map((boost) => (
            <form key={`${boost.type}-${boost.days}`} action={saveBoostPrice} className="flex flex-wrap items-end gap-3 border rounded-xl p-4">
              <input type="hidden" name="type" value={boost.type} />
              <input type="hidden" name="days" value={boost.days} />
              <div className="min-w-[200px] text-sm">
                <p className="font-bold text-gray-900">
                  {boost.type === 'featured' ? 'Destaque na pesquisa' : 'Prioridade na pesquisa'}
                </p>
                <p className="text-gray-500 text-xs">{boost.days} dias</p>
              </div>
              <label className="text-sm text-gray-600">
                Preço (MT)
                <input name="price" type="number" step="0.01" min="0" defaultValue={boost.price} className="block mt-1 border rounded-lg p-2" />
              </label>
              <button className="bg-blue-600 text-white px-4 py-2 rounded-lg font-bold text-sm">Guardar preço</button>
            </form>
          ))}
        </div>
      </section>
    </div>
  )
}
