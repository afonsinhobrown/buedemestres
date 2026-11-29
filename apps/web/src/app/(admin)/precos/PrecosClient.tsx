'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { deleteFault, saveCatalogPrice, saveFault, saveTravelRule } from './actions'

type AcaoResultado = { error?: string; success?: boolean }

type TravelRule = {
  id: string
  base_fee: string | number
  per_km: string | number
  included_km: string | number
  min_fee: string | number
  max_fee: string | number
  road_factor: string | number
  priority: number
}

type CatalogPrice = {
  id: string
  category_name: string
  name: string
  slug: string
  pricing_mode: string
  fixed_labor_amount: string | number | null
  min_labor: string | number | null
  max_labor: string | number | null
  active: boolean
}

type FaultPrice = {
  id: string
  category_id: number
  category_name: string
  slug: string
  label: string
  price: string | number
  active: boolean
  sort_order: number
}

const inputCls = 'w-full border rounded-lg px-2 py-1.5 text-sm'
const btnCls = 'bg-gray-900 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50'

export function PrecosClient({
  rule,
  catalog,
  faults,
  categories,
}: {
  rule?: TravelRule
  catalog: CatalogPrice[]
  faults: FaultPrice[]
  categories: { id: number; name: string }[]
}) {
  const [saving, setSaving] = useState<string | null>(null)

  async function executar(
    chave: string,
    acao: (formData: FormData) => Promise<AcaoResultado>,
    formData: FormData
  ) {
    setSaving(chave)
    const res = await acao(formData)
    setSaving(null)
    if (res?.error) toast.error(res.error)
    else toast.success('Alteração guardada.')
  }

  const porCategoria = categories
    .map((cat) => ({
      ...cat,
      itens: faults.filter((f) => f.category_id === cat.id),
    }))
    .filter((grupo) => grupo.itens.length > 0)

  return (
    <div className="space-y-10">
      <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-1">Deslocação</h2>
        <p className="text-sm text-gray-500 mb-5">
          Regra global usada em todo o lado: pedido, estimativa no formulário e proposta do mestre.
          Fórmula: taxa base + preço por km × (distância com fator de estrada − km incluídos), limitada ao mínimo/máximo.
        </p>
        {rule ? (
          <form
            action={(fd) => executar('travel', saveTravelRule, fd)}
            className="grid grid-cols-2 md:grid-cols-6 gap-4"
          >
            <input type="hidden" name="id" value={rule.id} />
            <Campo nome="base_fee" rotulo="Taxa base (MT)" valor={rule.base_fee} />
            <Campo nome="per_km" rotulo="Por km (MT)" valor={rule.per_km} />
            <Campo nome="included_km" rotulo="Km incluídos" valor={rule.included_km} />
            <Campo nome="min_fee" rotulo="Mínimo (MT)" valor={rule.min_fee} />
            <Campo nome="max_fee" rotulo="Máximo (MT)" valor={rule.max_fee} />
            <Campo nome="road_factor" rotulo="Fator de estrada" valor={rule.road_factor} />
            <div className="col-span-2 md:col-span-6 flex">
              <button disabled={saving === 'travel'} className={btnCls}>
                {saving === 'travel' ? 'A guardar...' : 'Guardar regra de deslocação'}
              </button>
            </div>
          </form>
        ) : (
          <p className="text-sm text-red-700">Não existe uma regra global de deslocação activa.</p>
        )}
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-1">Serviços predefinidos</h2>
        <p className="text-sm text-gray-500 mb-5">
          Preços de referência mostrados no catálogo. Deixar em branco quando o modo for “orçamento”.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="p-2">Categoria</th>
                <th className="p-2">Serviço</th>
                <th className="p-2">Modo</th>
                <th className="p-2">Fixo (MT)</th>
                <th className="p-2">Mín. (MT)</th>
                <th className="p-2">Máx. (MT)</th>
                <th className="p-2">Activo</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {catalog.map((row) => (
                <tr key={row.id}>
                  <form action={(fd) => executar(`cat-${row.id}`, saveCatalogPrice, fd)}>
                    <input type="hidden" name="id" value={row.id} />
                    <td className="p-2 text-xs text-gray-500">{row.category_name}</td>
                    <td className="p-2">
                      <input name="name" defaultValue={row.name} className={inputCls} />
                    </td>
                    <td className="p-2">
                      <select name="pricing_mode" defaultValue={row.pricing_mode} className={inputCls}>
                        <option value="fixed">Fixo</option>
                        <option value="hourly">Por hora</option>
                        <option value="quote">Orçamento</option>
                        <option value="hybrid">Misto</option>
                      </select>
                    </td>
                    <td className="p-2"><input name="fixed_labor_amount" type="number" step="0.01" defaultValue={row.fixed_labor_amount ?? ''} className={inputCls} /></td>
                    <td className="p-2"><input name="min_labor" type="number" step="0.01" defaultValue={row.min_labor ?? ''} className={inputCls} /></td>
                    <td className="p-2"><input name="max_labor" type="number" step="0.01" defaultValue={row.max_labor ?? ''} className={inputCls} /></td>
                    <td className="p-2 text-center"><input name="active" type="checkbox" defaultChecked={row.active} /></td>
                    <td className="p-2">
                      <button disabled={saving === `cat-${row.id}`} className={btnCls}>Guardar</button>
                    </td>
                  </form>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-6">
        <div>
          <h2 className="text-xl font-bold text-gray-900 mb-1">Avarias e preços</h2>
          <p className="text-sm text-gray-500">
            Lista apresentada ao cliente antes do pedido. “Outro” garante sempre um valor de serviço mesmo quando a avaria não está listada.
          </p>
        </div>

        {porCategoria.map((grupo) => (
          <div key={grupo.id} className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
            <h3 className="text-lg font-bold text-gray-900 mb-4">{grupo.name}</h3>
            <div className="overflow-x-auto mb-6">
              <table className="w-full text-left text-sm">
                <thead className="bg-gray-50 border-b">
                  <tr>
                    <th className="p-2">Avaria</th>
                    <th className="p-2">Preço (MT)</th>
                    <th className="p-2">Ordem</th>
                    <th className="p-2">Activo</th>
                    <th className="p-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {grupo.itens.map((f) => (
                    <tr key={f.id}>
                      <form action={(fd) => executar(`fault-${f.id}`, saveFault, fd)}>
                        <input type="hidden" name="id" value={f.id} />
                        <input type="hidden" name="slug" value={f.slug} />
                        <input type="hidden" name="category_id" value={f.category_id} />
                        <td className="p-2"><input name="label" defaultValue={f.label} className={inputCls} /></td>
                        <td className="p-2"><input name="price" type="number" step="0.01" defaultValue={f.price} className={inputCls} /></td>
                        <td className="p-2"><input name="sort_order" type="number" defaultValue={f.sort_order} className={inputCls} /></td>
                        <td className="p-2 text-center"><input name="active" type="checkbox" defaultChecked={f.active} /></td>
                        <td className="p-2 flex gap-2">
                          <button disabled={saving === `fault-${f.id}`} className={btnCls}>Guardar</button>
                          <button
                            formAction={(fd) => executar(`del-${f.id}`, deleteFault.bind(null, f.id), fd)}
                            className="bg-red-50 text-red-700 px-3 py-1.5 rounded-lg text-xs font-bold"
                          >
                            Eliminar
                          </button>
                        </td>
                      </form>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form
              action={(fd) => executar(`new-${grupo.id}`, saveFault, fd)}
              className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end border-t pt-4"
            >
              <input type="hidden" name="category_id" value={grupo.id} />
              <label className="text-xs text-gray-600">
                Nova avaria
                <input name="label" required placeholder="Ex: Motor não arranca" className={inputCls} />
              </label>
              <label className="text-xs text-gray-600">
                Preço (MT)
                <input name="price" type="number" step="0.01" min="0" required className={inputCls} />
              </label>
              <label className="text-xs text-gray-600">
                Ordem
                <input name="sort_order" type="number" defaultValue="50" className={inputCls} />
              </label>
              <button disabled={saving === `new-${grupo.id}`} className={`${btnCls} h-[34px]`}>
                Adicionar
              </button>
            </form>
          </div>
        ))}

        {porCategoria.length === 0 && (
          <p className="text-sm text-gray-500">Ainda não existem avarias configuradas.</p>
        )}
      </section>
    </div>
  )
}

function Campo({ nome, rotulo, valor }: { nome: string; rotulo: string; valor: string | number }) {
  return (
    <label className="text-xs text-gray-600">
      <span className="block font-bold text-gray-800 mb-1">{rotulo}</span>
      <input name={nome} type="number" step="any" defaultValue={String(valor)} className={inputCls} />
    </label>
  )
}
