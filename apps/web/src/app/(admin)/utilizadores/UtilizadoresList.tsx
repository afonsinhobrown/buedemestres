'use client'

import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { setUtilizadorAtivo } from './actions'

export type UtilizadorItem = {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  role: 'client' | 'provider'
  is_active: boolean
  created_at: string
  business_name: string | null
  verification: string | null
  temporary_access_until: string | null
  temporary_access_reason: string | null
  district_name: string | null
  balance: string | null
  requests: number
  jobs: number
}

const verificationLabels: Record<string, string> = {
  none: 'Sem verificação',
  pending: 'Em revisão',
  approved: 'Aprovado',
  rejected: 'Rejeitado',
}

export function UtilizadoresList({ items }: { items: UtilizadorItem[] }) {
  const [busy, setBusy] = useState<string | null>(null)

  async function alterar(item: UtilizadorItem) {
    setBusy(item.id)
    const result = await setUtilizadorAtivo(item.id, !item.is_active)
    setBusy(null)
    if (result.error) toast.error(result.error)
    else toast.success(item.is_active ? 'Utilizador bloqueado.' : 'Utilizador reativado.')
  }

  if (items.length === 0) {
    return (
      <div className="rounded-xl border border-gray-200 bg-white p-10 text-center text-gray-500">
        Nenhum utilizador encontrado com estes filtros.
      </div>
    )
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
          <tr>
            <th className="p-3"> Utilizador </th>
            <th className="p-3"> Tipo </th>
            <th className="p-3"> Distrito </th>
            <th className="p-3"> Documentos </th>
            <th className="p-3"> Actividade </th>
            <th className="p-3"> Estado </th>
            <th className="p-3 text-right"> Acção </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {items.map((item) => {
            const temporary =
              Boolean(item.temporary_access_until) &&
              new Date(item.temporary_access_until as string).getTime() > Date.now()

            return (
              <tr key={item.id} className="hover:bg-gray-50">
                <td className="p-3">
                  <Link href={`/utilizadores/${item.id}`} className="font-bold text-gray-900 hover:underline">
                    {item.full_name}
                  </Link>
                  {item.role === 'provider' && item.business_name ? (
                    <p className="text-xs text-gray-500">{item.business_name}</p>
                  ) : null}
                  <p className="text-xs text-gray-500">{item.email || item.phone || '—'}</p>
                  <p className="text-[11px] text-gray-400">
                    Desde {new Date(item.created_at).toLocaleDateString('pt-MZ')}
                  </p>
                </td>
                <td className="p-3">
                  <span
                    className={`rounded px-2 py-1 text-xs font-bold ${
                      item.role === 'provider'
                        ? 'bg-blue-100 text-blue-700'
                        : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {item.role === 'provider' ? 'Mestre' : 'Cliente'}
                  </span>
                </td>
                <td className="p-3 text-gray-600">{item.district_name || '—'}</td>
                <td className="p-3">
                  <span
                    className={`rounded px-2 py-1 text-xs font-bold ${
                      item.verification === 'approved'
                        ? 'bg-green-100 text-green-700'
                        : item.verification === 'rejected'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-700'
                    }`}
                  >
                    {verificationLabels[item.verification || 'none'] || item.verification}
                  </span>
                  {temporary ? (
                    <p
                      className="mt-1 text-[11px] text-amber-700"
                      title={item.temporary_access_reason || 'Acesso temporário'}
                    >
                      Temporário até{' '}
                      {new Date(item.temporary_access_until as string).toLocaleDateString('pt-MZ')}
                    </p>
                  ) : null}
                </td>
                <td className="p-3 text-gray-600">
                  <p>
                    {item.role === 'provider'
                      ? `${item.jobs} trabalhos`
                      : `${item.requests} pedidos`}
                  </p>
                  {item.role === 'provider' ? (
                    <p className="text-xs text-gray-400">
                      Carteira {Number(item.balance || 0).toFixed(2)} MT
                    </p>
                  ) : null}
                </td>
                <td className="p-3">
                  <span
                    className={`rounded px-2 py-1 text-xs font-bold ${
                      item.is_active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
                    }`}
                  >
                    {item.is_active ? 'Activo' : 'Bloqueado'}
                  </span>
                </td>
                <td className="p-3 text-right">
                  <button
                    onClick={() => alterar(item)}
                    disabled={busy === item.id}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold text-white transition-colors disabled:opacity-50 ${
                      item.is_active ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'
                    }`}
                  >
                    {busy === item.id
                      ? 'A guardar…'
                      : item.is_active
                        ? 'Bloquear'
                        : 'Reativar'}
                  </button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
