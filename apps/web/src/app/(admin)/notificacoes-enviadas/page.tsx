import Link from 'next/link'
import { redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'

type SearchParams = Promise<{ q?: string; type?: string }>

type Row = {
  id: string
  type: string
  title: string
  body: string | null
  data: Record<string, unknown> | null
  read_at: string | null
  created_at: string
  push_sent_at: string | null
  push_attempts: number | null
  push_last_error: string | null
  recipient_name: string | null
  recipient_email: string | null
  recipient_role: string | null
}

const TYPE_LABELS: Record<string, string> = {
  campanha: 'Campanha',
  promocao: 'Promoção',
  registration_reminder: 'Lembrete de registo',
  temporary_access: 'Acesso temporário',
  request_cancelled: 'Pedido cancelado',
  request_expired: 'Pedido expirado',
  request_accepted: 'Pedido aceite',
  new_request: 'Novo pedido',
  wallet_topup: 'Carregamento de carteira',
  payment_held: 'Pagamento retido',
  payment_released: 'Pagamento libertado',
  payment_confirmed: 'Pagamento confirmado',
  payment_failed: 'Pagamento falhou',
  payout_requested: 'Pedido de saque recebido',
  payout_completed: 'Transferência concluída',
  payout_failed: 'Transferência falhou',
  service_started: 'Serviço iniciado',
  service_finished: 'Serviço concluído',
  master_en_route: 'Mestre a caminho',
  master_arrived: 'Mestre chegou',
  job_completed: 'Trabalho concluído',
}

const ROLE_LABELS: Record<string, string> = {
  client: 'Cliente',
  provider: 'Mestre',
  admin: 'Admin',
  superadmin: 'Superadmin',
  finance: 'Financeiro',
  support: 'Apoio',
  moderator: 'Moderador',
}

function formatDate(value: string | null) {
  if (!value) return '—'
  return new Date(value).toLocaleString('pt-MZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default async function NotificacoesEnviadasPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) redirect('/entrar')

  const sp = await searchParams
  const q = (sp.q || '').trim()
  const type = (sp.type || '').trim()

  const conditions: string[] = []
  const params: unknown[] = []
  if (q) {
    params.push(`%${q}%`)
    const i = params.length
    conditions.push(
      `(n.title ilike $${i} or coalesce(n.body, '') ilike $${i} or coalesce(p.full_name, '') ilike $${i} or coalesce(p.email, '') ilike $${i})`
    )
  }
  if (type) {
    params.push(type)
    conditions.push(`n.type = $${params.length}`)
  }
  const where = conditions.length ? `where ${conditions.join(' and ')}` : ''

  const [rowsRes, typesRes, statsRes] = await Promise.all([
    db.query<Row>(
      `select n.id, n.type, n.title, n.body, n.data, n.read_at, n.created_at,
              n.push_sent_at, n.push_attempts, n.push_last_error,
              p.full_name as recipient_name, p.email as recipient_email, p.role::text as recipient_role
         from notifications n
         join profiles p on p.id = n.profile_id
         ${where}
        order by n.created_at desc
        limit 300`,
      params
    ),
    db.query<{ type: string; total: number }>(
      `select type, count(*)::int as total from notifications group by type order by total desc`
    ),
    db.query<{ total: number; push_enviados: number; lidas: number }>(
      `select count(*)::int as total,
              count(*) filter (where push_sent_at is not null)::int as push_enviados,
              count(*) filter (where read_at is not null)::int as lidas
         from notifications`
    ),
  ])

  const stats = statsRes.rows[0] || { total: 0, push_enviados: 0, lidas: 0 }

  return (
    <div className="mx-auto min-h-screen max-w-6xl bg-gray-50 p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-2xl font-black text-gray-900">Notificações enviadas</h1>
        <p className="mt-1 text-sm text-gray-600">
          Registo de todas as notificações enviadas aos utilizadores (campanhas, promoções, pedidos,
          pagamentos e avisos de sistema), com o estado da leitura e do envio push.
        </p>
      </div>

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-gray-500">Total enviadas</p>
          <p className="mt-1 text-2xl font-black text-gray-900">{stats.total}</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-gray-500">Push enviado</p>
          <p className="mt-1 text-2xl font-black text-gray-900">{stats.push_enviados}</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-[11px] font-bold uppercase text-gray-500">Lidas</p>
          <p className="mt-1 text-2xl font-black text-gray-900">{stats.lidas}</p>
        </div>
      </div>

      <form method="get" className="mb-4 flex flex-wrap items-center gap-2">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Pesquisar por título, texto ou destinatário..."
          className="min-w-[240px] flex-1 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900"
        />
        <select
          name="type"
          defaultValue={type}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 outline-none focus:border-gray-900"
        >
          <option value="">Todos os tipos</option>
          {typesRes.rows.map((t) => (
            <option key={t.type} value={t.type}>
              {TYPE_LABELS[t.type] || t.type} ({t.total})
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-gray-700"
        >
          Filtrar
        </button>
        {(q || type) && (
          <Link
            href="/notificacoes-enviadas"
            className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-bold text-gray-700 transition-colors hover:bg-gray-100"
          >
            Limpar
          </Link>
        )}
      </form>

      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {rowsRes.rows.length === 0 ? (
          <p className="p-8 text-center text-sm text-gray-400">Nenhuma notificação encontrada.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-[11px] uppercase text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-bold">Data</th>
                  <th className="px-4 py-3 font-bold">Destinatário</th>
                  <th className="px-4 py-3 font-bold">Tipo</th>
                  <th className="px-4 py-3 font-bold">Notificação</th>
                  <th className="px-4 py-3 font-bold">Leitura</th>
                  <th className="px-4 py-3 font-bold">Push</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rowsRes.rows.map((row) => {
                  const data = row.data || {}
                  const pushStatus = row.push_sent_at
                    ? { label: 'Enviado', cls: 'bg-green-100 text-green-700' }
                    : row.push_last_error
                      ? { label: 'Erro', cls: 'bg-red-100 text-red-700' }
                      : { label: 'Pendente', cls: 'bg-gray-100 text-gray-600' }
                  return (
                    <tr key={row.id} className="align-top">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-500">
                        {formatDate(row.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-gray-900">{row.recipient_name || '—'}</p>
                        <p className="text-xs text-gray-500">{row.recipient_email || '—'}</p>
                        <p className="text-[11px] text-gray-400">
                          {ROLE_LABELS[row.recipient_role || ''] || row.recipient_role || '—'}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-700">
                          {TYPE_LABELS[row.type] || row.type}
                        </span>
                        {typeof data.promo_code === 'string' && data.promo_code ? (
                          <p className="mt-1 text-[11px] text-gray-500">
                            {data.promo_code}
                            {data.discount_pct ? ` (${data.discount_pct}%)` : ''}
                          </p>
                        ) : null}
                      </td>
                      <td className="max-w-md px-4 py-3">
                        <p className="font-semibold text-gray-900">{row.title}</p>
                        {row.body ? (
                          <p className="mt-0.5 line-clamp-3 text-xs leading-5 text-gray-600">{row.body}</p>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {row.read_at ? (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-bold text-blue-700">
                            Lida
                          </span>
                        ) : (
                          <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-[11px] font-bold text-yellow-700">
                            Não lida
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${pushStatus.cls}`}>
                          {pushStatus.label}
                        </span>
                        {row.push_sent_at ? (
                          <p className="mt-1 text-[11px] text-gray-400">{formatDate(row.push_sent_at)}</p>
                        ) : row.push_last_error ? (
                          <p className="mt-1 max-w-[160px] truncate text-[11px] text-red-500" title={row.push_last_error}>
                            {row.push_last_error}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="mt-3 text-xs text-gray-400">A mostrar até 300 notificações mais recentes.</p>
    </div>
  )
}
