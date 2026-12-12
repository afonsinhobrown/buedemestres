'use client'

import { useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { resolverOcorrencia, type IncidentAction } from './actions'

export type OcorrenciaItem = {
  id: string
  kind: string
  kind_label: string
  description: string | null
  status: string
  resolution: string | null
  reporter_role: string
  reporter_name: string | null
  target_name: string | null
  target_role: string | null
  target_active: boolean | null
  other_name: string | null
  other_active: boolean | null
  ticket_number: string | null
  job_id: string | null
  payment_status: string | null
  payment_amount: string | null
  target_previous: number
  created_at: string
}

const papel: Record<string, string> = { client: 'Cliente', provider: 'Mestre', system: 'Sistema' }

export function OcorrenciasList({ items, podeBanir }: { items: OcorrenciaItem[]; podeBanir: boolean }) {
  const [busy, setBusy] = useState<string | null>(null)
  const [notas, setNotas] = useState<Record<string, string>>({})

  async function decidir(item: OcorrenciaItem, action: IncidentAction) {
    const textos: Record<IncidentAction, string> = {
      ban_both: `Banir ${item.target_name ?? 'denunciado'} e ${item.other_name ?? 'a outra parte'}? Ficam sem acesso às apps e ao site.`,
      ban_target: `Banir ${item.target_name ?? 'o denunciado'}? Fica sem acesso às apps e ao site.`,
      dismiss: 'Arquivar esta ocorrência sem consequências?',
      resolve: 'Marcar como resolvida (sem banimento)?',
    }
    if (!window.confirm(textos[action])) return
    setBusy(item.id)
    const result = await resolverOcorrencia(item.id, action, notas[item.id] || '')
    setBusy(null)
    if (result.error) toast.error(result.error)
    else toast.success(action.startsWith('ban') ? `${result.banned} conta(s) banida(s).` : 'Ocorrência actualizada.')
  }

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-10 text-center text-gray-500">
        Sem ocorrências com estes filtros.
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {items.map((item) => {
        const aberta = item.status === 'open'
        const grave = item.kind === 'off_platform_payment' || item.kind === 'suspected_off_platform'
        return (
          <div
            key={item.id}
            className={`rounded-xl border bg-white p-4 shadow-sm ${grave && aberta ? 'border-red-300' : 'border-gray-200'}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-gray-900">{item.kind_label}</div>
                <div className="text-xs text-gray-500">
                  {new Date(item.created_at).toLocaleString('pt-MZ')} · reportado por {papel[item.reporter_role]}
                  {item.reporter_name ? ` (${item.reporter_name})` : ''}
                  {item.ticket_number ? (
                    <>
                      {' · '}
                      <Link className="text-blue-700 underline" href={`/tickets/${item.ticket_number}`}>
                        ticket #{item.ticket_number}
                      </Link>
                    </>
                  ) : null}
                </div>
              </div>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                  aberta ? 'bg-amber-100 text-amber-800' : item.status === 'confirmed' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'
                }`}
              >
                {aberta ? 'Por decidir' : item.status === 'confirmed' ? 'Confirmada' : item.status === 'dismissed' ? 'Arquivada' : 'Resolvida'}
              </span>
            </div>

            {item.description && <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{item.description}</p>}

            <div className="mt-3 grid gap-2 text-xs text-gray-600 sm:grid-cols-3">
              <div>
                <span className="font-bold">Denunciado:</span> {item.target_name ?? '—'}
                {item.target_role ? ` (${papel[item.target_role] ?? item.target_role})` : ''}
                {item.target_active === false ? ' · BANIDO' : ''}
                {item.target_previous > 0 ? ` · ${item.target_previous} ocorrência(s) anteriores` : ''}
              </div>
              <div>
                <span className="font-bold">Outra parte:</span> {item.other_name ?? '—'}
                {item.other_active === false ? ' · BANIDO' : ''}
              </div>
              <div>
                <span className="font-bold">Pagamento:</span>{' '}
                {item.payment_status ? `${item.payment_status} · MT ${Number(item.payment_amount || 0).toLocaleString('pt-MZ')}` : 'sem pagamento pela app'}
              </div>
            </div>

            {!aberta && item.resolution && (
              <p className="mt-2 text-xs text-gray-500">Decisão: {item.resolution}</p>
            )}

            {aberta && (
              <div className="mt-3 space-y-2">
                <input
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  placeholder="Nota da decisão (opcional, fica no registo)"
                  value={notas[item.id] || ''}
                  onChange={(e) => setNotas((n) => ({ ...n, [item.id]: e.target.value }))}
                />
                <div className="flex flex-wrap gap-2">
                  {podeBanir && (
                    <>
                      <button
                        disabled={busy === item.id}
                        onClick={() => decidir(item, 'ban_both')}
                        className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        Confirmar e banir ambos
                      </button>
                      <button
                        disabled={busy === item.id}
                        onClick={() => decidir(item, 'ban_target')}
                        className="rounded-lg bg-red-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-600 disabled:opacity-50"
                      >
                        Banir só o denunciado
                      </button>
                    </>
                  )}
                  <button
                    disabled={busy === item.id}
                    onClick={() => decidir(item, 'resolve')}
                    className="rounded-lg bg-gray-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-gray-900 disabled:opacity-50"
                  >
                    Resolvida sem banimento
                  </button>
                  <button
                    disabled={busy === item.id}
                    onClick={() => decidir(item, 'dismiss')}
                    className="rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-bold text-gray-700 hover:bg-gray-100 disabled:opacity-50"
                  >
                    Arquivar
                  </button>
                </div>
                {item.payment_status === 'disputed' && item.ticket_number && (
                  <p className="text-xs text-amber-700">
                    O pagamento está retido. Decide o dinheiro (libertar ao mestre ou reembolsar o cliente) no{' '}
                    <Link className="underline" href={`/tickets/${item.ticket_number}`}>ticket #{item.ticket_number}</Link>.
                  </p>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
