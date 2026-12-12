import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Toaster } from 'sonner'
import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { INCIDENT_LABELS } from '@/lib/incidents'
import { OcorrenciasList, type OcorrenciaItem } from './OcorrenciasList'

type SearchParams = Promise<{ status?: string }>

export default async function OcorrenciasPage({ searchParams }: { searchParams: SearchParams }) {
  const session = await verifySession()
  if (!['admin', 'superadmin', 'support', 'moderator'].includes(session.role || '')) redirect('/entrar')

  const sp = await searchParams
  const status = sp.status === 'all' ? 'all' : sp.status === 'closed' ? 'closed' : 'open'
  const where =
    status === 'open' ? `where i.status = 'open'` : status === 'closed' ? `where i.status <> 'open'` : ''

  const { rows } = await db.query<Omit<OcorrenciaItem, 'kind_label'>>(
    `select i.id, i.kind, i.description, i.status, i.resolution, i.reporter_role,
            rp.full_name as reporter_name,
            tp.full_name as target_name, tp.role::text as target_role, tp.is_active as target_active,
            op.full_name as other_name, op.is_active as other_active,
            i.ticket_number::text as ticket_number, i.job_id,
            jp.status::text as payment_status, jp.amount::text as payment_amount,
            (select count(*)::int from job_incidents x
              where x.target_id = i.target_id and x.id <> i.id and x.created_at < i.created_at) as target_previous,
            i.created_at
       from job_incidents i
       left join profiles rp on rp.id = i.reporter_id
       left join profiles tp on tp.id = i.target_id
       left join profiles op on op.id = i.other_party_id
       left join job_payments jp on jp.job_id = i.job_id
       ${where}
      order by (i.status = 'open') desc,
               (i.kind in ('off_platform_payment', 'suspected_off_platform')) desc,
               i.created_at desc
      limit 200`
  )

  const items: OcorrenciaItem[] = rows.map((row) => ({ ...row, kind_label: INCIDENT_LABELS[row.kind] ?? row.kind }))
  const tab = (value: string, label: string) => (
    <Link
      href={`/ocorrencias?status=${value}`}
      className={`rounded-lg px-3 py-1.5 text-xs font-bold ${status === value ? 'bg-gray-900 text-white' : 'bg-white text-gray-700 border border-gray-200'}`}
    >
      {label}
    </Link>
  )

  return (
    <div className="mx-auto min-h-screen max-w-5xl bg-gray-50 p-6 lg:p-8">
      <Toaster position="top-right" richColors />
      <h1 className="text-2xl font-black text-gray-900">Ocorrências e banimentos</h1>
      <p className="mt-1 text-sm text-gray-600">
        Denúncias de clientes e mestres e suspeitas detectadas pelo sistema. Pagamento fora da plataforma confirmado leva ao
        banimento das duas contas; se uma das partes denunciou a proposta da outra, bane só o denunciado.
      </p>
      <div className="my-4 flex gap-2">
        {tab('open', 'Por decidir')}
        {tab('closed', 'Decididas')}
        {tab('all', 'Todas')}
      </div>
      <OcorrenciasList items={items} podeBanir={['admin', 'superadmin'].includes(session.role || '')} />
    </div>
  )
}
