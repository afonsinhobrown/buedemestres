import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { redirect } from 'next/navigation'
import { Toaster } from 'sonner'
import { UtilizadoresList, type UtilizadorItem } from './UtilizadoresList'

type SearchParams = Promise<{ q?: string; role?: string; status?: string; kyc?: string }>

export default async function UtilizadoresAdminPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) redirect('/entrar')

  const sp = await searchParams
  const q = (sp.q || '').trim()
  const role = sp.role === 'client' || sp.role === 'provider' ? sp.role : ''
  const status = sp.status === 'active' || sp.status === 'blocked' ? sp.status : ''
  const kyc =
    sp.kyc === 'none' || sp.kyc === 'pending' || sp.kyc === 'approved' || sp.kyc === 'rejected'
      ? sp.kyc
      : ''

  const conditions = [`p.role in ('client', 'provider')`]
  const params: unknown[] = []

  if (q) {
    params.push(`%${q}%`)
    const i = params.length
    conditions.push(
      `(p.full_name ilike $${i} or coalesce(p.email, '') ilike $${i} or coalesce(p.phone, '') ilike $${i} or coalesce(pp.business_name, '') ilike $${i})`
    )
  }
  if (role) {
    params.push(role)
    conditions.push(`p.role = $${params.length}`)
  }
  if (status === 'active') conditions.push('p.is_active = true')
  if (status === 'blocked') conditions.push('p.is_active = false')
  if (kyc) {
    params.push(kyc)
    conditions.push(`coalesce(pp.verification::text, 'none') = $${params.length}`)
  }

  const [{ rows }, countsRes] = await Promise.all([
    db.query<UtilizadorItem>(
      `select p.id, p.full_name, p.email, p.phone, p.role, p.is_active, p.created_at,
              pp.business_name, pp.verification::text as verification,
              pp.temporary_access_until, pp.temporary_access_reason,
              d.name as district_name,
              (select balance from wallets w where w.profile_id = p.id) as balance,
              (select count(*)::int from service_requests sr where sr.client_id = p.id) as requests,
              (select count(*)::int from jobs j where j.provider_id = p.id) as jobs
         from profiles p
         left join provider_profiles pp on pp.profile_id = p.id
         left join districts d on d.id = coalesce(pp.district_id, p.district_id)
        where ${conditions.join(' and ')}
        order by p.created_at desc
        limit 200`,
      params
    ),
    db.query<{ role: string; is_active: boolean; total: number }>(
      `select role, is_active, count(*)::int as total
         from profiles
        where role in ('client', 'provider')
        group by role, is_active`
    ),
  ])

  const countFor = (targetRole: string, active: boolean) =>
    countsRes.rows
      .filter((row) => row.role === targetRole && row.is_active === active)
      .reduce((sum, row) => sum + Number(row.total || 0), 0)

  const clientes = countFor('client', true) + countFor('client', false)
  const mestres = countFor('provider', true) + countFor('provider', false)

  return (
    <div className="p-6 lg:p-8 max-w-7xl mx-auto bg-gray-50 min-h-screen">
      <Toaster position="top-right" richColors />

      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Utilizadores</h1>
        <p className="text-sm text-gray-500">
          Clientes e mestres cadastrados na plataforma. Bloquear impede acesso e novas operações;
          reativar devolve o acesso imediato.
        </p>
      </div>

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Clientes</p>
          <p className="text-2xl font-bold text-gray-900">{clientes}</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Mestres</p>
          <p className="text-2xl font-bold text-gray-900">{mestres}</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Clientes bloqueados</p>
          <p className="text-2xl font-bold text-red-600">{countFor('client', false)}</p>
        </div>
        <div className="rounded-xl border border-gray-200 bg-white p-4">
          <p className="text-xs uppercase text-gray-500">Mestres bloqueados</p>
          <p className="text-2xl font-bold text-red-600">{countFor('provider', false)}</p>
        </div>
      </div>

      <form method="get" className="mb-5 grid gap-3 rounded-xl border border-gray-200 bg-white p-4 sm:grid-cols-4">
        <input
          name="q"
          defaultValue={q}
          placeholder="Nome, email, telefone ou oficina"
          className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
        />
        <select name="role" defaultValue={role} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
          <option value="">Todos os tipos</option>
          <option value="client">Clientes</option>
          <option value="provider">Mestres</option>
        </select>
        <select name="status" defaultValue={status} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
          <option value="">Todos os estados</option>
          <option value="active">Activos</option>
          <option value="blocked">Bloqueados</option>
        </select>
        <div className="flex gap-2">
          <select name="kyc" defaultValue={kyc} className="min-w-0 flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm">
            <option value="">Toda a verificação</option>
            <option value="none">Sem verificação</option>
            <option value="pending">Em revisão</option>
            <option value="approved">Aprovado</option>
            <option value="rejected">Rejeitado</option>
          </select>
          <button
            type="submit"
            className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-bold text-white hover:bg-black"
          >
            Filtrar
          </button>
          <a
            href="/utilizadores"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50"
          >
            Limpar
          </a>
        </div>
      </form>

      <UtilizadoresList items={rows} />
    </div>
  )
}
