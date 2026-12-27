import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { redirect } from 'next/navigation'
import { approvePayoutAction, rejectPayoutAction, resolveUnknownTransferAction, togglePayoutApproval } from './actions'

function money(value: unknown) {
  return Number(value || 0).toLocaleString('pt-MZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function methodLabel(method: string, msisdn: string | null, bank: string | null, account: string | null) {
  if (method === 'emola') return `e-Mola · ${msisdn || '—'}`
  if (method === 'mpesa') return `M-Pesa · ${msisdn || '—'}`
  if (method === 'bank_transfer') return `${bank || 'Banco'} · ${account || '—'}`
  return method
}

export default async function PagamentosAprovacaoPage() {
  const session = await verifySession()
  if (!['superadmin', 'finance'].includes(session.role || '')) redirect('/entrar')

  const [{ rows: settingRows }, { rows: payoutRows }, { rows: unknownRows }] = await Promise.all([
    db.query<{ value: unknown }>(`select value from app_settings where key = 'payout_require_approval' limit 1`),
    db.query(
      `select p.id, p.amount, p.method, p.msisdn, p.account_name, p.bank_name, p.account_number,
              p.status, p.created_at, pr.full_name as provider_name, pr.email as provider_email
         from payouts p
         join profiles pr on pr.id = p.provider_id
        where p.status in ('pending', 'processing')
        order by p.created_at asc`
    ),
    // Enviados há mais de 30 minutos e ainda sem resposta da PaySuite.
    db.query<{ kind: string; id: string; name: string | null; amount: string; created_at: string; note: string | null }>(
      `select 'payout' as kind, p.provider_ref as id, pr.full_name as name, p.amount, p.created_at, p.failure_reason as note
         from payouts p join profiles pr on pr.id = p.provider_id
        where p.status = 'processing' and p.provider_ref is not null and p.created_at < now() - interval '30 minutes'
       union all
       select 'payout', b.provider_ref, pr.full_name, b.amount, b.created_at, b.failure_reason
         from payout_batches b join profiles pr on pr.id = b.provider_id
        where b.status = 'processing' and b.provider_ref is not null and b.created_at < now() - interval '30 minutes'
       union all
       select 'partner', pp.provider_ref, pa.name, pp.amount, pp.created_at, pp.failure_reason
         from partner_payouts pp join partners pa on pa.id = pp.partner_id
        where pp.status = 'processing' and pp.provider_ref is not null and pp.created_at < now() - interval '30 minutes'
       union all
       select 'refund', r.id::text, pr.full_name, r.amount, r.created_at, r.failure_reason
         from job_refunds r join profiles pr on pr.id = r.client_id
        where r.destination = 'paysuite' and r.status = 'processing' and r.created_at < now() - interval '30 minutes'
       order by created_at asc`
    ),
  ])

  const requireApproval = settingRows[0]?.value === true || String(settingRows[0]?.value) === 'true'
  const pending = payoutRows.filter((p) => p.status === 'pending')
  const processing = payoutRows.filter((p) => p.status === 'processing')

  return (
    <div className="p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Pagamentos por Aprovação</h1>
        <p className="text-gray-500">
          Controla se os saques dos mestres são enviados automaticamente pelo sistema ou apenas após aprovação da equipa.
        </p>
      </div>

      <div className={`rounded-2xl border p-6 mb-8 shadow-sm ${requireApproval ? 'bg-amber-50 border-amber-300' : 'bg-emerald-50 border-emerald-300'}`}>
        <div className="flex items-center justify-between gap-6 flex-wrap">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-1">Estado actual</p>
            <p className={`text-xl font-black ${requireApproval ? 'text-amber-700' : 'text-emerald-700'}`}>
              {requireApproval ? 'ON — pagamentos por aprovação' : 'OFF — pagamento automático pelo sistema'}
            </p>
            <p className="text-sm text-gray-600 mt-2 max-w-2xl">
              {requireApproval
                ? 'Os pedidos ficam pendentes até a equipa aprovar. Ao aprovar, o sistema envia o valor para os dados do mestre.'
                : 'O mestre pede e o sistema paga automaticamente (via PaySuite), sem intervenção humana.'}
            </p>
          </div>
          <form action={togglePayoutApproval}>
            <input type="hidden" name="enabled" value={requireApproval ? 'false' : 'true'} />
            <button
              type="submit"
              className={`px-6 py-3 rounded-xl font-black text-sm shadow-sm transition-colors ${
                requireApproval
                  ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                  : 'bg-amber-600 text-white hover:bg-amber-700'
              }`}
            >
              {requireApproval ? 'Desativar (pagar automaticamente)' : 'Ativar (exigir aprovação)'}
            </button>
          </form>
        </div>
      </div>

      {unknownRows.length > 0 && (
        <div className="bg-white border border-amber-300 rounded-2xl shadow-sm overflow-hidden mb-6">
          <div className="px-6 py-4 border-b border-amber-100 bg-amber-50">
            <h2 className="text-lg font-bold text-amber-800">Por verificar na PaySuite ({unknownRows.length})</h2>
            <p className="text-sm text-gray-600 mt-1">
              Enviados sem resposta. Procura a referência no extracto da PaySuite antes de escolher: «Não saiu» devolve
              o valor.
            </p>
          </div>
          <div className="divide-y divide-gray-100">
            {unknownRows.map((u) => (
              <div key={`${u.kind}-${u.id}`} className="p-5 flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <p className="font-bold text-gray-900">
                    {{ payout: 'Saque', partner: 'Sócio', refund: 'Estorno' }[u.kind]} · {u.name || '—'}
                  </p>
                  <p className="text-sm text-gray-600 break-all">Referência: {u.id}</p>
                  {u.note && <p className="text-xs text-gray-500 mt-1">{u.note}</p>}
                  <p className="text-xs text-gray-400 mt-1">{new Date(u.created_at).toLocaleString('pt-MZ')}</p>
                </div>
                <p className="text-2xl font-black text-gray-900">{money(u.amount)} MT</p>
                {session.role === 'superadmin' && (
                  <div className="flex gap-2">
                    {['true', 'false'].map((paid) => (
                      <form key={paid} action={resolveUnknownTransferAction}>
                        <input type="hidden" name="kind" value={u.kind} />
                        <input type="hidden" name="id" value={u.id} />
                        <input type="hidden" name="paid" value={paid} />
                        <button
                          type="submit"
                          className={
                            paid === 'true'
                              ? 'bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-emerald-700'
                              : 'bg-red-50 text-red-700 border border-red-200 px-4 py-2 rounded-lg font-bold text-sm hover:bg-red-100'
                          }
                        >
                          {paid === 'true' ? 'Foi pago' : 'Não saiu'}
                        </button>
                      </form>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex justify-between items-center">
          <h2 className="text-lg font-bold text-gray-900">Pedidos pendentes</h2>
          <span className="text-sm font-semibold text-gray-500">{pending.length}</span>
        </div>
        {pending.length === 0 ? (
          <p className="p-8 text-center text-gray-400">Sem pedidos à espera de aprovação.</p>
        ) : (
          <div className="divide-y divide-gray-100">
            {pending.map((p) => (
              <div key={p.id} className="p-5 flex items-center justify-between gap-4 flex-wrap">
                <div>
                  <p className="font-bold text-gray-900">{p.provider_name || 'Mestre'}</p>
                  <p className="text-xs text-gray-500">{p.provider_email || '—'}</p>
                  <p className="text-sm text-gray-600 mt-1">
                    {methodLabel(p.method, p.msisdn, p.bank_name, p.account_number)}
                    {p.account_name ? ` · titular: ${p.account_name}` : ''}
                  </p>
                  <p className="text-xs text-gray-400 mt-1">
                    Pedido em {new Date(p.created_at).toLocaleString('pt-MZ')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-2xl font-black text-gray-900">{money(p.amount)} MT</p>
                </div>
                <div className="flex gap-2">
                  <form action={approvePayoutAction}>
                    <input type="hidden" name="payoutId" value={p.id} />
                    <button
                      type="submit"
                      className="bg-emerald-600 text-white px-4 py-2 rounded-lg font-bold text-sm hover:bg-emerald-700"
                    >
                      Aprovar e pagar
                    </button>
                  </form>
                  <form action={rejectPayoutAction}>
                    <input type="hidden" name="payoutId" value={p.id} />
                    <button
                      type="submit"
                      className="bg-red-50 text-red-700 border border-red-200 px-4 py-2 rounded-lg font-bold text-sm hover:bg-red-100"
                    >
                      Rejeitar
                    </button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {processing.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-2xl shadow-sm overflow-hidden mt-6">
          <div className="px-6 py-4 border-b border-gray-100">
            <h2 className="text-lg font-bold text-gray-900">Em processamento</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {processing.map((p) => (
              <div key={p.id} className="p-5 flex items-center justify-between gap-4">
                <div>
                  <p className="font-bold text-gray-900">{p.provider_name || 'Mestre'}</p>
                  <p className="text-sm text-gray-600">{methodLabel(p.method, p.msisdn, p.bank_name, p.account_number)}</p>
                </div>
                <p className="text-lg font-black text-amber-600">{money(p.amount)} MT</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
