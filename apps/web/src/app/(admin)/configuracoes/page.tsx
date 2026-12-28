import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { redirect } from 'next/navigation'
import { Toaster } from 'sonner'
import { getSandboxSettings } from '@/lib/sandbox'
import { getSettingsValues } from '@/lib/platform-settings'
import { ConfiguracoesForm, type Plan } from './ConfiguracoesForm'
import { TaxasForm } from './TaxasForm'
import { VoltarDashboard } from '@/components/layout/VoltarDashboard'
import Link from 'next/link'

export default async function ConfiguracoesPage() {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) redirect('/entrar')

  const sandbox = await getSandboxSettings()
  const [plansRes, boostRes] = await Promise.all([
    db.query(
      `select id, code, name, price, priority_hours, weekend_priority,
              recurring_visibility, rating_boost, is_active, audience, badge,
              duration_days, sort_order
         from plans order by sort_order, id`
    ),
    db.query(
      `select type::text as type, days, price
         from boost_prices order by type, days`
    ),
  ])
  const isSuperadmin = session.role === 'superadmin'
  // Taxas e regras financeiras são editáveis no painel por admin/superadmin.
  // A divisão de receita entre sócios só aparece para superadmin.
  const settings = await getSettingsValues()

  return (
    <div className="p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">
      <Toaster position="top-right" richColors />
      <div className="mb-4"><VoltarDashboard href={session.role === 'superadmin' ? '/superadmin' : '/tickets'} /></div>
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Configurações</h1>
        <p className="text-gray-500">Taxas, regras financeiras, modo sandbox e planos.</p>
        <Link
          href="/precos"
          className="mt-3 inline-flex rounded-lg bg-gray-900 px-4 py-2 text-sm font-bold text-white hover:bg-gray-700"
        >
          Configurar preços da plataforma →
        </Link>
      </div>
      <div className="mb-10">
        <h2 className="text-2xl font-bold text-gray-900 mb-1">Taxas e regras financeiras</h2>
        <p className="text-gray-500 mb-6">
          Valores editáveis sem deploy. Aplicam-se de imediato a comissões, multas, escrow e,
          apenas para superadmin, à aprovação dos saques e à divisão da receita entre sócios.
        </p>
        <TaxasForm values={settings} isSuperadmin={isSuperadmin} />
      </div>
      <ConfiguracoesForm
        sandbox={sandbox}
        plans={plansRes.rows as unknown as Plan[]}
        boostPrices={boostRes.rows as unknown as { type: string; days: number; price: number }[]}
      />
    </div>
  )
}
