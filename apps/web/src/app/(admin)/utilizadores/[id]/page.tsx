import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { getSupabaseAdmin } from '@/lib/supabase-admin'
import { Toaster } from 'sonner'

type PageProps = { params: Promise<{ id: string }> }

type ProfileRow = {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  role: string
  is_active: boolean
  created_at: string
  district_name: string | null
  business_name: string | null
  bio: string | null
  verification: string | null
  verified_at: string | null
  is_published: boolean | null
  is_available: boolean | null
  accepts_platform_jobs: boolean | null
  service_radius_km: number | null
  rating_avg: string | null
  review_count: number | null
  completed_jobs: number | null
  temporary_access_until: string | null
  temporary_access_reason: string | null
  balance: string | null
  requests: number | null
  jobs: number | null
}

type DocRow = {
  id: string
  doc_type: string
  doc_number: string | null
  front_path: string
  back_path: string | null
  selfie_path: string
  status: string
  stage: string | null
  rejection_reason: string | null
  created_at: string
  reviewed_at: string | null
  reviewed_by_name: string | null
  front_url?: string | null
  back_url?: string | null
  selfie_url?: string | null
}

const verificationLabels: Record<string, string> = {
  none: 'Sem verificação',
  pending: 'Em revisão',
  approved: 'Aprovado',
  rejected: 'Rejeitado',
}

const statusLabels: Record<string, string> = {
  pending: 'Pendente',
  approved: 'Aprovado',
  rejected: 'Rejeitado',
  none: 'Sem estado',
}

function formatDate(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pt-MZ')
}

async function withSignedUrls(rows: DocRow[]): Promise<DocRow[]> {
  const supabase = getSupabaseAdmin()
  if (!supabase) return rows

  const paths = new Set<string>()
  for (const row of rows) {
    for (const value of [row.front_path, row.back_path, row.selfie_path]) {
      if (value && !String(value).startsWith('http')) paths.add(value)
    }
  }
  if (paths.size === 0) return rows

  const { data, error } = await supabase.storage
    .from('verification-documents')
    .createSignedUrls([...paths], 60 * 60)

  if (error || !data) {
    console.error('Erro ao gerar URLs assinadas dos documentos:', error)
    return rows
  }

  const signed = new Map<string, string>()
  for (const item of data) {
    if (item.path && item.signedUrl) signed.set(item.path, item.signedUrl)
  }

  const resolve = (value: string | null) => {
    if (!value) return null
    if (value.startsWith('http')) return value
    return signed.get(value) || null
  }

  return rows.map((row) => ({
    ...row,
    front_url: resolve(row.front_path),
    back_url: resolve(row.back_path),
    selfie_url: resolve(row.selfie_path),
  }))
}

export default async function UtilizadorDetalhePage({ params }: PageProps) {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) redirect('/entrar')

  const { id } = await params

  const profileRes = await db.query<ProfileRow>(
    `select p.id, p.full_name, p.email, p.phone, p.role, p.is_active, p.created_at::text,
            d.name as district_name,
            pp.business_name, pp.bio, pp.verification::text as verification, pp.verified_at::text,
            pp.is_published, pp.is_available, pp.accepts_platform_jobs, pp.service_radius_km,
            pp.rating_avg::text, pp.review_count, pp.completed_jobs,
            pp.temporary_access_until::text, pp.temporary_access_reason,
            (select balance from wallets w where w.profile_id = p.id) as balance,
            (select count(*)::int from service_requests sr where sr.client_id = p.id) as requests,
            (select count(*)::int from jobs j where j.provider_id = p.id) as jobs
       from profiles p
       left join provider_profiles pp on pp.profile_id = p.id
       left join districts d on d.id = coalesce(pp.district_id, p.district_id)
      where p.id = $1
      limit 1`,
    [id]
  )

  const profile = profileRes.rows[0]
  if (!profile) notFound()

  const docsRes = await db.query<DocRow>(
    `select v.id, v.doc_type, v.doc_number, v.front_path, v.back_path, v.selfie_path,
            v.status::text, v.stage::text as stage, v.rejection_reason,
            v.created_at::text, v.reviewed_at::text,
            rp.full_name as reviewed_by_name
       from verification_documents v
       left join profiles rp on rp.id = v.reviewed_by
      where v.provider_id = $1
      order by v.created_at desc`,
    [id]
  )

  const docs = await withSignedUrls(docsRes.rows)

  return (
    <div className="p-6 lg:p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">
      <Toaster position="top-right" richColors />

      <div className="mb-6 flex items-center justify-between gap-4">
        <div>
          <Link href="/utilizadores" className="text-sm text-gray-500 hover:text-gray-900">
            ← Voltar a utilizadores
          </Link>
          <h1 className="mt-2 text-2xl font-bold text-gray-900">{profile.full_name}</h1>
          <p className="text-sm text-gray-500">
            {profile.role === 'provider' ? 'Mestre' : profile.role === 'client' ? 'Cliente' : profile.role}
            {profile.business_name ? ` · ${profile.business_name}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          <span
            className={`rounded px-3 py-1.5 text-sm font-bold ${
              profile.is_active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'
            }`}
          >
            {profile.is_active ? 'Activo' : 'Bloqueado'}
          </span>
          {profile.role === 'provider' && (
            <span
              className={`rounded px-3 py-1.5 text-sm font-bold ${
                profile.verification === 'approved'
                  ? 'bg-green-100 text-green-700'
                  : profile.verification === 'rejected'
                    ? 'bg-red-100 text-red-700'
                    : 'bg-amber-100 text-amber-700'
              }`}
            >
              {verificationLabels[profile.verification || 'none'] || profile.verification}
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-gray-200 bg-white p-5">
          <h2 className="mb-4 text-lg font-bold text-gray-900">Dados da conta</h2>
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-gray-500">ID</dt><dd className="font-mono text-xs text-gray-800 break-all">{profile.id}</dd></div>
            <div><dt className="text-gray-500">Registo</dt><dd className="text-gray-900">{formatDate(profile.created_at)}</dd></div>
            <div><dt className="text-gray-500">Email</dt><dd className="text-gray-900">{profile.email || '—'}</dd></div>
            <div><dt className="text-gray-500">Telefone</dt><dd className="text-gray-900">{profile.phone || '—'}</dd></div>
            <div><dt className="text-gray-500">Distrito</dt><dd className="text-gray-900">{profile.district_name || '—'}</dd></div>
            <div><dt className="text-gray-500">Tipo</dt><dd className="text-gray-900">{profile.role}</dd></div>
            {profile.role === 'client' && (
              <div><dt className="text-gray-500">Pedidos</dt><dd className="text-gray-900">{profile.requests ?? 0}</dd></div>
            )}
          </dl>
        </section>

        {profile.role === 'provider' && (
          <section className="rounded-xl border border-gray-200 bg-white p-5">
            <h2 className="mb-4 text-lg font-bold text-gray-900">Perfil de mestre</h2>
            <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
              <div><dt className="text-gray-500">Oficina/Negócio</dt><dd className="text-gray-900">{profile.business_name || '—'}</dd></div>
              <div><dt className="text-gray-500">Verificação</dt><dd className="text-gray-900">{verificationLabels[profile.verification || 'none'] || profile.verification}</dd></div>
              <div><dt className="text-gray-500">Verificado em</dt><dd className="text-gray-900">{formatDate(profile.verified_at)}</dd></div>
              <div><dt className="text-gray-500">Publicado / Disponível</dt><dd className="text-gray-900">{profile.is_published ? 'Sim' : 'Não'} / {profile.is_available ? 'Sim' : 'Não'}</dd></div>
              <div><dt className="text-gray-500">Aceita pedidos plataforma</dt><dd className="text-gray-900">{profile.accepts_platform_jobs ? 'Sim' : 'Não'}</dd></div>
              <div><dt className="text-gray-500">Raio</dt><dd className="text-gray-900">{profile.service_radius_km ? `${profile.service_radius_km} km` : '—'}</dd></div>
              <div><dt className="text-gray-500">Trabalhos / Avaliação</dt><dd className="text-gray-900">{profile.completed_jobs ?? 0} · {profile.rating_avg ?? '—'} ({profile.review_count ?? 0})</dd></div>
              <div><dt className="text-gray-500">Carteira</dt><dd className="text-gray-900">{Number(profile.balance || 0).toFixed(2)} MT</dd></div>
              <div className="sm:col-span-2"><dt className="text-gray-500">Acesso temporário</dt><dd className="text-gray-900">{profile.temporary_access_until ? `Até ${formatDate(profile.temporary_access_until)}${profile.temporary_access_reason ? ` — ${profile.temporary_access_reason}` : ''}` : '—'}</dd></div>
              {profile.bio && <div className="sm:col-span-2"><dt className="text-gray-500">Bio</dt><dd className="text-gray-900 whitespace-pre-wrap">{profile.bio}</dd></div>}
            </dl>
          </section>
        )}
      </div>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-5">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Documentos de verificação</h2>
            <p className="text-sm text-gray-500">Histórico de submissões KYC deste utilizador.</p>
          </div>
          <span className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm font-bold text-gray-700">
            {docs.length} documento(s)
          </span>
        </div>

        {docs.length === 0 ? (
          <div className="rounded-lg border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">
            Nenhum documento submetido.
          </div>
        ) : (
          <div className="space-y-6">
            {docs.map((doc) => (
              <article key={doc.id} className="rounded-lg border border-gray-200 p-4">
                <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-gray-200 px-2 py-1 text-xs font-bold uppercase text-gray-800">
                        {doc.doc_type}
                      </span>
                      <span
                        className={`rounded px-2 py-1 text-xs font-bold ${
                          doc.status === 'approved'
                            ? 'bg-green-100 text-green-700'
                            : doc.status === 'rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-700'
                        }`}
                      >
                        {statusLabels[doc.status] || doc.status}
                      </span>
                      {doc.stage && <span className="text-xs text-gray-500">Etapa: {doc.stage}</span>}
                    </div>
                    <p className="mt-2 text-sm text-gray-700">Nº: <span className="font-medium">{doc.doc_number || '—'}</span></p>
                    <p className="text-xs text-gray-500">Submetido: {formatDate(doc.created_at)}</p>
                    <p className="text-xs text-gray-500">
                      Revisão: {formatDate(doc.reviewed_at)}{doc.reviewed_by_name ? ` · por ${doc.reviewed_by_name}` : ''}
                    </p>
                    {doc.rejection_reason && (
                      <p className="mt-2 text-sm text-red-700">Motivo da rejeição: {doc.rejection_reason}</p>
                    )}
                  </div>
                  <p className="font-mono text-[11px] text-gray-400 break-all">{doc.id}</p>
                </div>

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-gray-600">Frente</p>
                    {doc.front_url ? (
                      <a href={doc.front_url} target="_blank" rel="noreferrer" className="block">
                        <img src={doc.front_url} alt="Documento frente" className="h-56 w-full rounded-lg border border-gray-200 bg-gray-100 object-contain" />
                      </a>
                    ) : (
                      <div className="flex h-56 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-800">
                        Imagem indisponível (configurar chave de serviço do Supabase).
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-gray-600">Verso</p>
                    {doc.back_path ? (
                      doc.back_url ? (
                        <a href={doc.back_url} target="_blank" rel="noreferrer" className="block">
                          <img src={doc.back_url} alt="Documento verso" className="h-56 w-full rounded-lg border border-gray-200 bg-gray-100 object-contain" />
                        </a>
                      ) : (
                        <div className="flex h-56 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-800">
                          Imagem indisponível.
                        </div>
                      )
                    ) : (
                      <div className="flex h-56 items-center justify-center rounded-lg border border-gray-200 bg-gray-50 p-4 text-center text-sm text-gray-500">
                        Sem verso.
                      </div>
                    )}
                  </div>
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-gray-600">Selfie</p>
                    {doc.selfie_url ? (
                      <a href={doc.selfie_url} target="_blank" rel="noreferrer" className="block">
                        <img src={doc.selfie_url} alt="Selfie" className="h-56 w-full rounded-lg border border-gray-200 bg-gray-100 object-contain" />
                      </a>
                    ) : (
                      <div className="flex h-56 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 p-4 text-center text-sm text-amber-800">
                        Imagem indisponível (configurar chave de serviço do Supabase).
                      </div>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
