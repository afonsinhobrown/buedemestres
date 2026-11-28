import { createClient } from '@supabase/supabase-js'
import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { VerificacoesList } from './VerificacoesList'
import { TemporaryAccessList, type TemporaryAccessItem } from './TemporaryAccessList'
import { Toaster } from 'sonner'
import { redirect } from 'next/navigation'

function deriveSupabaseUrl(): string | null {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) return process.env.NEXT_PUBLIC_SUPABASE_URL
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return null
  const match = databaseUrl.match(/postgres\.([a-z0-9]+)\./)
  if (!match) return null
  return `https://${match[1]}.supabase.co`
}

type VerificationRow = {
  id: string
  doc_type: string
  doc_number: string | null
  front_path: string
  back_path: string | null
  selfie_path: string
  status: 'pending' | 'approved' | 'rejected'
  created_at: string
  provider_name: string
  front_url?: string | null
  back_url?: string | null
  selfie_url?: string | null
}

async function withSignedUrls(rows: VerificationRow[]): Promise<VerificationRow[]> {
  const url = deriveSupabaseUrl()
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceKey) return rows

  const supabase = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const paths = new Set<string>()
  const pathKeys = ['front_path', 'back_path', 'selfie_path'] as const
  for (const row of rows) {
    for (const key of pathKeys) {
      const value = row[key]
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

  return rows.map((row) => ({
    ...row,
    front_url: row.front_path?.startsWith('http') ? row.front_path : signed.get(row.front_path) || null,
    back_url: !row.back_path
      ? null
      : row.back_path.startsWith('http')
      ? row.back_path
      : signed.get(row.back_path) || null,
    selfie_url: row.selfie_path?.startsWith('http') ? row.selfie_path : signed.get(row.selfie_path) || null,
  }))
}

export default async function VerificacoesAdminPage() {
  const session = await verifySession()
  
  if (!['admin', 'superadmin'].includes(session.role)) {
    redirect('/entrar')
  }

  const featureRes = await db.query<{ has_columns: boolean; has_function: boolean }>(
    `select
       exists (
         select 1 from information_schema.columns
          where table_schema = 'public'
            and table_name = 'provider_profiles'
            and column_name = 'temporary_access_until'
       ) as has_columns,
       to_regprocedure('public.expire_temporary_provider_access()') is not null as has_function`
  )
  const temporaryFeature = featureRes.rows[0] ?? { has_columns: false, has_function: false }

  if (temporaryFeature.has_function) {
    await db.query('select expire_temporary_provider_access()').catch((error) => {
      console.warn('Expiração de acessos temporários indisponível:', error)
    })
  }

  const res = await db.query(`
    SELECT 
      v.id, v.doc_type, v.doc_number, v.front_path, v.back_path, v.selfie_path, v.status, v.created_at,
      p.full_name as provider_name
    FROM verification_documents v
    JOIN profiles p ON p.id = v.provider_id
    WHERE v.status = 'pending'
    ORDER BY v.created_at ASC
  `)

  const items = (await withSignedUrls(res.rows as VerificationRow[])).map((item) => ({
    ...item,
    front_url: item.front_url ?? null,
    back_url: item.back_url ?? null,
    selfie_url: item.selfie_url ?? null,
  }))

  let temporaryItems: TemporaryAccessItem[] = []
  if (temporaryFeature.has_columns) {
    const temporaryRes = await db.query<{
      id: string
      full_name: string
      business_name: string
      verification: string
      temporary_access_until: string | null
      pending_docs: number
      created_at: string
    }>(
      `select pp.profile_id::text as id,
              p.full_name,
              pp.business_name,
              pp.verification::text,
              pp.temporary_access_until::text,
              (
                select count(*)::int
                  from verification_documents v
                 where v.provider_id = pp.profile_id and v.status = 'pending'
              ) as pending_docs,
              pp.created_at::text
         from provider_profiles pp
         join profiles p on p.id = pp.profile_id
        where p.is_active = true
          and p.role = 'provider'
          and (
            pp.verification <> 'approved'
            or pp.temporary_access_until is not null
            or not exists (
                 select 1
                   from verification_documents v
                  where v.provider_id = pp.profile_id
                    and v.status in ('pending', 'approved')
               )
          )
        order by pp.created_at desc
        limit 50`
    )
    temporaryItems = temporaryRes.rows as TemporaryAccessItem[]
  }

  return (
    <div className="p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">
      <Toaster position="top-right" richColors />

      <div className="mb-8 flex flex-wrap justify-between items-end gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Verificações (KYC)</h1>
          <p className="text-gray-500">
            Documentos submetidos e mestres que ainda não enviaram documentos.
          </p>
        </div>
        <div className="flex gap-2">
          <div className="bg-blue-100 text-blue-800 px-4 py-2 rounded-lg font-bold">
            {res.rows.length} documento(s)
          </div>
          {temporaryFeature.has_columns && (
            <div className="bg-amber-100 text-amber-800 px-4 py-2 rounded-lg font-bold">
              {temporaryItems.length} sem documentos
            </div>
          )}
        </div>
      </div>

      {temporaryFeature.has_columns ? (
        <section className="mb-10">
          <div className="mb-4">
            <h2 className="text-xl font-bold text-gray-900">Mestres pendentes sem documentos</h2>
            <p className="text-sm text-gray-500">
              {temporaryItems.length} mestre(s) activo(s) ainda sem documentos submetidos.
              Podes dar acesso temporário enquanto completam o KYC.
            </p>
          </div>
          <TemporaryAccessList items={temporaryItems} />
        </section>
      ) : (
        <div className="mb-8 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Acesso temporário indisponível: falta aplicar a migration `0260_temporary_provider_access.sql` na base de dados.
        </div>
      )}

      <section>
        <h2 className="mb-3 text-xl font-bold text-gray-900">Documentos submetidos</h2>
        <VerificacoesList items={items} />
      </section>
    </div>
  )
}
