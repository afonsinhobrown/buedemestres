'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import {
  deleteCatalogService,
  deleteFault,
  deleteServicePriceRule,
  saveCatalogService,
  saveFault,
  saveServicePriceRule,
  saveTravelRule,
  saveUrgencyRule,
} from './actions'

type AcaoResultado = { error?: string; success?: boolean }
type Opcao = { id: number | string; name: string }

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
  category_id: number
  category_name: string
  name: string
  slug: string
  description: string | null
  pricing_mode: string
  fulfillment_mode: string
  fixed_labor_amount: string | number | null
  min_labor: string | number | null
  max_labor: string | number | null
  duration_min: number
  parts_included: boolean
  active: boolean
  sort_order: number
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

type ServicePriceRule = {
  id: string
  scope: 'global' | 'category' | 'district' | 'catalog'
  category_id: number | null
  district_id: number | null
  catalog_id: string | null
  fixed_amount: string | number
  priority: number
  active: boolean
  effective_from: string
}

type UrgencyRule = {
  id: string
  urgency_level: 'sos' | 'today'
  multiplier: string | number
  active: boolean
}

const inputCls = 'w-full border rounded-lg px-2 py-1.5 text-sm'
const selectCls = 'w-full border rounded-lg px-2 py-1.5 text-sm bg-white'
const btnCls = 'bg-gray-900 text-white px-3 py-1.5 rounded-lg text-xs font-bold disabled:opacity-50'
const delCls = 'bg-red-50 text-red-700 px-3 py-1.5 rounded-lg text-xs font-bold'

const MODOS_PRECO = [
  { value: 'fixed', label: 'Preço fixo' },
  { value: 'hourly', label: 'Por hora' },
  { value: 'quote', label: 'Orçamento' },
  { value: 'hybrid', label: 'Misto' },
]

const MODOS_ENTREGA = [
  { value: 'on_site', label: 'Ao domicílio' },
  { value: 'remote', label: 'Remoto' },
  { value: 'pickup', label: 'Recolha' },
  { value: 'delivery', label: 'Entrega' },
]

const AMBITOS = [
  { value: 'global', label: 'Todo o país' },
  { value: 'category', label: 'Categoria' },
  { value: 'district', label: 'Área / distrito' },
  { value: 'catalog', label: 'Serviço específico' },
]

function dataLocal(valor?: string | null): string {
  if (!valor) return ''
  const data = new Date(valor)
  if (Number.isNaN(data.getTime())) return ''
  return data.toISOString().slice(0, 16)
}

export function PrecosClient({
  rule,
  catalog,
  faults,
  rules,
  urgency,
  categories,
  districts,
}: {
  rule?: TravelRule
  catalog: CatalogPrice[]
  faults: FaultPrice[]
  rules: ServicePriceRule[]
  urgency: UrgencyRule[]
  categories: Opcao[]
  districts: Opcao[]
}) {
  const [saving, setSaving] = useState<string | null>(null)
  const [novoAmbito, setNovoAmbito] = useState('district')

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

  const catalogoPorId = new Map(catalog.map((s) => [s.id, s.name]))
  const porCategoria = categories
    .map((cat) => ({
      ...cat,
      itens: faults.filter((f) => String(f.category_id) === String(cat.id)),
    }))
    .filter((grupo) => grupo.itens.length > 0)

  const nomeAmbito = (r: ServicePriceRule) => {
    if (r.scope === 'global') return 'Todo o país'
    if (r.scope === 'category') return `Categoria: ${categories.find((c) => c.id === r.category_id)?.name || r.category_id}`
    if (r.scope === 'catalog') return `Serviço: ${catalogoPorId.get(r.catalog_id || '') || r.catalog_id}`
    const area = districts.find((d) => d.id === r.district_id)?.name || 'qualquer área'
    const servico = r.catalog_id ? catalogoPorId.get(r.catalog_id) : null
    const categoria = r.category_id ? categories.find((c) => c.id === r.category_id)?.name : null
    return `Área: ${area}${servico ? ` · ${servico}` : categoria ? ` · ${categoria}` : ''}`
  }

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
        <h2 className="text-xl font-bold text-gray-900 mb-1">Urgência</h2>
        <p className="text-sm text-gray-500 mb-5">
          Acréscimo automático sobre o valor do serviço. Exemplo: 1,3 = +30% e 1,5 = +50%.
          A deslocação continua a ser cobrada à parte pela sua própria regra.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {urgency.map((u) => (
            <form
              key={u.id}
              action={(fd) => executar(`urg-${u.id}`, saveUrgencyRule, fd)}
              className="grid grid-cols-2 gap-3 items-end border border-gray-200 rounded-xl p-4"
            >
              <input type="hidden" name="id" value={u.id} />
              <input type="hidden" name="urgency_level" value={u.urgency_level} />
              <div className="col-span-2 font-bold text-sm text-gray-800">
                {u.urgency_level === 'sos' ? 'SOS / emergência' : 'Pedido para hoje'}
              </div>
              <label className="text-xs text-gray-600">
                Multiplicador
                <input
                  name="multiplier"
                  type="number"
                  step="0.01"
                  min="1"
                  max="3"
                  defaultValue={u.multiplier}
                  className={inputCls}
                />
              </label>
              <label className="flex items-center gap-2 text-xs text-gray-700 pb-1.5">
                <input name="active" type="checkbox" defaultChecked={u.active} />
                Activo
              </label>
              <button disabled={saving === `urg-${u.id}`} className={`${btnCls} col-span-2`}>
                {saving === `urg-${u.id}` ? 'A guardar...' : 'Guardar urgência'}
              </button>
            </form>
          ))}
        </div>
        {urgency.length === 0 && (
          <p className="text-sm text-red-700 mt-3">Não existem regras de urgência configuradas.</p>
        )}
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-1">Catálogo de serviços</h2>
        <p className="text-sm text-gray-500 mb-5">
          Aqui os serviços entram no sistema. O preço é sempre uma coluna desta tabela — nunca texto livre no pedido.
          Para desactivar, desmarca “Activo”; o histórico dos pedidos permanece intacto.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="p-2">Categoria</th>
                <th className="p-2">Serviço</th>
                <th className="p-2">Modo</th>
                <th className="p-2">Entrega</th>
                <th className="p-2">Fixo (MT)</th>
                <th className="p-2">Mín. (MT)</th>
                <th className="p-2">Máx. (MT)</th>
                <th className="p-2">Min.</th>
                <th className="p-2">Peças</th>
                <th className="p-2">Ordem</th>
                <th className="p-2">Activo</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {catalog.map((row) => (
                <tr key={row.id}>
                  <form action={(fd) => executar(`cat-${row.id}`, saveCatalogService, fd)}>
                    <input type="hidden" name="id" value={row.id} />
                    <input type="hidden" name="slug" value={row.slug} />
                    <td className="p-2">
                      <select name="category_id" defaultValue={row.category_id} className={selectCls}>
                        {categories.map((c) => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2 min-w-[190px]">
                      <input name="name" defaultValue={row.name} className={inputCls} required />
                      <input name="description" defaultValue={row.description || ''} placeholder="Descrição curta" className={`${inputCls} mt-1`} />
                    </td>
                    <td className="p-2">
                      <select name="pricing_mode" defaultValue={row.pricing_mode} className={selectCls}>
                        {MODOS_PRECO.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    </td>
                    <td className="p-2">
                      <select name="fulfillment_mode" defaultValue={row.fulfillment_mode} className={selectCls}>
                        {MODOS_ENTREGA.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                      </select>
                    </td>
                    <td className="p-2"><input name="fixed_labor_amount" type="number" step="0.01" min="0" defaultValue={row.fixed_labor_amount ?? ''} className={inputCls} /></td>
                    <td className="p-2"><input name="min_labor" type="number" step="0.01" min="0" defaultValue={row.min_labor ?? ''} className={inputCls} /></td>
                    <td className="p-2"><input name="max_labor" type="number" step="0.01" min="0" defaultValue={row.max_labor ?? ''} className={inputCls} /></td>
                    <td className="p-2"><input name="duration_min" type="number" min="0" defaultValue={row.duration_min} className={inputCls} /></td>
                    <td className="p-2 text-center"><input name="parts_included" type="checkbox" defaultChecked={row.parts_included} /></td>
                    <td className="p-2"><input name="sort_order" type="number" defaultValue={row.sort_order} className={inputCls} /></td>
                    <td className="p-2 text-center"><input name="active" type="checkbox" defaultChecked={row.active} /></td>
                    <td className="p-2 flex gap-2">
                      <button disabled={saving === `cat-${row.id}`} className={btnCls}>Guardar</button>
                      <button
                        formAction={(fd) => executar(`catdel-${row.id}`, deleteCatalogService.bind(null, row.id), fd)}
                        className={delCls}
                      >
                        Desactivar
                      </button>
                    </td>
                  </form>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form
          action={(fd) => executar('cat-new', saveCatalogService, fd)}
          className="grid grid-cols-1 md:grid-cols-5 gap-3 items-end border-t mt-4 pt-4"
        >
          <label className="text-xs text-gray-600">
            Categoria
            <select name="category_id" required className={selectCls}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="text-xs text-gray-600">
            Nome do serviço
            <input name="name" required placeholder="Ex: Troca de óleo" className={inputCls} />
          </label>
          <label className="text-xs text-gray-600">
            Modo
            <select name="pricing_mode" defaultValue="fixed" className={selectCls}>
              {MODOS_PRECO.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
          </label>
          <label className="text-xs text-gray-600">
            Preço fixo (MT)
            <input name="fixed_labor_amount" type="number" step="0.01" min="0" placeholder="Deixar vazio para orçamento" className={inputCls} />
          </label>
          <button disabled={saving === 'cat-new'} className={`${btnCls} h-[34px]`}>
            Adicionar serviço
          </button>
        </form>
      </section>

      <section className="bg-white border border-gray-200 rounded-2xl p-6 shadow-sm">
        <h2 className="text-xl font-bold text-gray-900 mb-1">Preços fixos por área</h2>
        <p className="text-sm text-gray-500 mb-5">
          Uma regra de área substitui o preço do catálogo no momento do pedido e do pagamento.
          Prioridade: área+serviço → área+categoria → área → serviço → categoria → país inteiro.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="p-2">Âmbito</th>
                <th className="p-2">Área</th>
                <th className="p-2">Categoria</th>
                <th className="p-2">Serviço</th>
                <th className="p-2">Preço (MT)</th>
                <th className="p-2">Prioridade</th>
                <th className="p-2">Desde</th>
                <th className="p-2">Activo</th>
                <th className="p-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rules.map((r) => (
                <tr key={r.id}>
                  <form action={(fd) => executar(`rule-${r.id}`, saveServicePriceRule, fd)}>
                    <input type="hidden" name="id" value={r.id} />
                    <td className="p-2">
                      <RegraAmbito scope={r.scope} />
                    </td>
                    <td className="p-2">
                      <select name="district_id" defaultValue={r.district_id ?? ''} className={selectCls}>
                        <option value="">—</option>
                        {districts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </td>
                    <td className="p-2">
                      <select name="category_id" defaultValue={r.category_id ?? ''} className={selectCls}>
                        <option value="">—</option>
                        {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td className="p-2 min-w-[170px]">
                      <select name="catalog_id" defaultValue={r.catalog_id ?? ''} className={selectCls}>
                        <option value="">—</option>
                        {catalog.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <span className="text-[10px] text-gray-400">{nomeAmbito(r)}</span>
                    </td>
                    <td className="p-2"><input name="fixed_amount" type="number" step="0.01" min="0" defaultValue={r.fixed_amount} className={inputCls} required /></td>
                    <td className="p-2"><input name="priority" type="number" defaultValue={r.priority} className={inputCls} /></td>
                    <td className="p-2"><input name="effective_from" type="datetime-local" defaultValue={dataLocal(r.effective_from)} className={inputCls} /></td>
                    <td className="p-2 text-center"><input name="active" type="checkbox" defaultChecked={r.active} /></td>
                    <td className="p-2 flex gap-2">
                      <button disabled={saving === `rule-${r.id}`} className={btnCls}>Guardar</button>
                      <button
                        formAction={(fd) => executar(`ruledel-${r.id}`, deleteServicePriceRule.bind(null, r.id), fd)}
                        className={delCls}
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
          action={(fd) => executar('rule-new', saveServicePriceRule, fd)}
          className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end border-t mt-4 pt-4"
        >
          <label className="text-xs text-gray-600">
            Âmbito
            <select name="scope" value={novoAmbito} onChange={(e) => setNovoAmbito(e.target.value)} className={selectCls}>
              {AMBITOS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </label>
          {(novoAmbito === 'district' || novoAmbito === 'category') && (
            <label className="text-xs text-gray-600">
              {novoAmbito === 'district' ? 'Área (distrito)' : 'Categoria'}
              <select name={novoAmbito === 'district' ? 'district_id' : 'category_id'} required className={selectCls}>
                <option value="">Selecciona…</option>
                {(novoAmbito === 'district' ? districts : categories).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </label>
          )}
          {novoAmbito === 'catalog' && (
            <label className="text-xs text-gray-600">
              Serviço
              <select name="catalog_id" required className={selectCls}>
                <option value="">Selecciona…</option>
                {catalog.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
          )}
          {novoAmbito === 'district' && (
            <>
              <label className="text-xs text-gray-600">
                Só categoria (opcional)
                <select name="category_id" defaultValue="" className={selectCls}>
                  <option value="">Todas</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className="text-xs text-gray-600">
                Só serviço (opcional)
                <select name="catalog_id" defaultValue="" className={selectCls}>
                  <option value="">Todos</option>
                  {catalog.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </>
          )}
          <label className="text-xs text-gray-600">
            Preço fixo (MT)
            <input name="fixed_amount" type="number" step="0.01" min="0" required className={inputCls} />
          </label>
          <label className="text-xs text-gray-600">
            Prioridade
            <input name="priority" type="number" defaultValue="0" className={inputCls} />
          </label>
          <button disabled={saving === 'rule-new'} className={`${btnCls} h-[34px]`}>
            Adicionar regra
          </button>
        </form>
        {rules.length === 0 && (
          <p className="text-sm text-gray-500 mt-4">Ainda não existem preços fixos por área.</p>
        )}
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
                        <td className="p-2"><input name="price" type="number" step="0.01" min="0" defaultValue={f.price} className={inputCls} /></td>
                        <td className="p-2"><input name="sort_order" type="number" defaultValue={f.sort_order} className={inputCls} /></td>
                        <td className="p-2 text-center"><input name="active" type="checkbox" defaultChecked={f.active} /></td>
                        <td className="p-2 flex gap-2">
                          <button disabled={saving === `fault-${f.id}`} className={btnCls}>Guardar</button>
                          <button
                            formAction={(fd) => executar(`del-${f.id}`, deleteFault.bind(null, f.id), fd)}
                            className={delCls}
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

function RegraAmbito({ scope }: { scope: ServicePriceRule['scope'] }) {
  return (
    <select name="scope" defaultValue={scope} className={selectCls}>
      {AMBITOS.map((a) => (
        <option key={a.value} value={a.value}>{a.label}</option>
      ))}
    </select>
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
