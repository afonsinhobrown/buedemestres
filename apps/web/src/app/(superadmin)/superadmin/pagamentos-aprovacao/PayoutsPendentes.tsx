'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { rejectPayoutAction, sendPayoutsAction } from './actions'

export type PendingPayout = {
  id: string
  providerId: string
  name: string
  email: string | null
  destination: string
  amount: number
  requestedAt: string
  overdue: boolean
}

function money(value: number) {
  return value.toLocaleString('pt-MZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function count(total: number, one: string, many: string) {
  return `${total} ${total === 1 ? one : many}`
}

export function PayoutsPendentes({ items }: { items: PendingPayout[] }) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  const [confirming, setConfirming] = useState<PendingPayout[] | null>(null)
  const [busy, startTransition] = useTransition()

  // Depois de actualizar a página, ignorar escolhas que já não estão pendentes.
  const chosen = items.filter((item) => selected.has(item.id))
  const overdue = items.filter((item) => item.overdue).length

  function toggle(id: string) {
    const next = new Set(selected)
    if (!next.delete(id)) next.add(id)
    setSelected(next)
  }

  function send(list: PendingPayout[]) {
    startTransition(async () => {
      const result = await sendPayoutsAction(list.map((item) => item.id))
      setConfirming(null)
      setSelected(new Set())
      if ('error' in result) {
        toast.error(result.error)
        return
      }
      const { sent, failed, unknown, remaining, blocked } = result.summary
      if (sent > 0) toast.success(`${count(sent, 'pagamento enviado', 'pagamentos enviados')} à PaySuite.`)
      if (failed > 0) {
        toast.error(`${count(failed, 'pagamento recusado', 'pagamentos recusados')}. O valor voltou à carteira e o mestre foi avisado.`)
      }
      if (unknown > 0) toast.warning(`${count(unknown, 'pagamento', 'pagamentos')} sem resposta: vê «Por verificar na PaySuite».`)
      if (blocked) {
        toast.error(`A PaySuite recusou por causa da conta da plataforma: ${blocked}. ${count(remaining, 'saque continua pendente', 'saques continuam pendentes')}.`)
      } else if (remaining > 0) {
        toast.warning(`${count(remaining, 'saque ficou', 'saques ficaram')} por enviar. Carrega de novo para continuar.`)
      }
      if (sent + failed + unknown + remaining === 0) toast.info('Estes saques já tinham sido tratados.')
    })
  }

  function reject(id: string) {
    startTransition(async () => {
      const result = await rejectPayoutAction(id)
      if (result.error) toast.error(result.error)
      else toast.success('Saque rejeitado. O valor voltou à carteira do mestre.')
    })
  }

  const total = (list: PendingPayout[]) => list.reduce((sum, item) => sum + item.amount, 0)

  return (
    <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Pedidos pendentes ({items.length})</h2>
          {overdue > 0 && (
            <p className="text-sm font-bold text-red-700">
              {count(overdue, 'pedido passou', 'pedidos passaram')} das 24 horas prometidas.
            </p>
          )}
        </div>
        {items.length > 0 && (
          <div className="flex gap-2 flex-wrap">
            <button
              type="button"
              disabled={busy || chosen.length === 0}
              onClick={() => setConfirming(chosen)}
              className="bg-gray-900 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-gray-700 disabled:opacity-40"
            >
              Enviar escolhidos ({chosen.length})
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(items)}
              className="bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-emerald-700 disabled:opacity-40"
            >
              Enviar a todos ({items.length})
            </button>
          </div>
        )}
      </div>

      {confirming && (
        <div role="alertdialog" aria-label="Confirmar envio" className="px-6 py-4 bg-amber-50 border-b border-amber-200">
          <p className="font-bold text-gray-900">
            Enviar {money(total(confirming))} MT a{' '}
            {count(new Set(confirming.map((item) => item.providerId)).size, 'mestre', 'mestres')} (
            {count(confirming.length, 'saque', 'saques')})?
          </p>
          <p className="text-sm text-gray-600 mt-1">
            O dinheiro vai para a conta que cada mestre indicou e não pode ser desfeito.
          </p>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => send(confirming)}
              className="bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-emerald-700 disabled:opacity-40"
            >
              {busy ? 'A enviar...' : 'Confirmar envio'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(null)}
              className="bg-white border border-gray-300 text-gray-700 px-4 py-2 rounded-lg font-bold text-sm disabled:opacity-40"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <p className="p-8 text-center text-gray-400">Sem pedidos à espera de envio.</p>
      ) : (
        <div className="divide-y divide-gray-100">
          <label className="px-5 py-3 flex items-center gap-3 text-sm font-bold text-gray-700 cursor-pointer">
            <input
              type="checkbox"
              className="h-5 w-5"
              disabled={busy || confirming !== null}
              checked={chosen.length === items.length}
              onChange={() => setSelected(new Set(chosen.length === items.length ? [] : items.map((item) => item.id)))}
            />
            Escolher todos
          </label>
          {items.map((item) => (
            <div key={item.id} className="p-5 flex items-center justify-between gap-4 flex-wrap">
              <label className="flex items-start gap-3 cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  className="h-5 w-5 mt-0.5 shrink-0"
                  disabled={busy || confirming !== null}
                  checked={selected.has(item.id)}
                  onChange={() => toggle(item.id)}
                />
                <span className="min-w-0">
                  <span className="block font-bold text-gray-900">{item.name}</span>
                  <span className="block text-xs text-gray-500 break-all">{item.email || '—'}</span>
                  <span className="block text-sm text-gray-600 mt-1">{item.destination}</span>
                  <span className={`block text-xs mt-1 ${item.overdue ? 'text-red-700 font-bold' : 'text-gray-500'}`}>
                    Pedido em {item.requestedAt}
                    {item.overdue ? ' · passou das 24 horas' : ''}
                  </span>
                </span>
              </label>
              <div className="flex items-center gap-4">
                <p className="text-2xl font-black text-gray-900">{money(item.amount)} MT</p>
                <button
                  type="button"
                  disabled={busy || confirming !== null}
                  onClick={() => reject(item.id)}
                  className="bg-red-50 text-red-700 border border-red-200 px-4 py-2 rounded-lg font-bold text-sm hover:bg-red-100 disabled:opacity-40"
                >
                  Rejeitar
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
