import { db } from '@/lib/db'
import { verifySession } from '@/lib/session'
import { redirect } from 'next/navigation'
import Link from 'next/link'
import { Toaster } from 'sonner'
import { VoltarDashboard } from '@/components/layout/VoltarDashboard'
import { PrecosClient } from './PrecosClient'

export type TravelRule = {
  id: string
  base_fee: string | number
  per_km: string | number
  included_km: string | number
  min_fee: string | number
  max_fee: string | number
  road_factor: string | number
  priority: number
}

export type CatalogPrice = {
  id: string
  category_id: number
  category_name: string
  name: string
  slug: string
  description: string | null
  pricing_mode: string
  fulfillment_mode: string
  fixed_labor_amount: string | number | null
  min_labor: string | number | null
  max_labor: string | number | null
  duration_min: number
  parts_included: boolean
  active: boolean
  sort_order: number
}

export type FaultPrice = {
  id: string
  category_id: number
  category_name: string
  slug: string
  label: string
  price: string | number
  active: boolean
  sort_order: number
}

export type ServicePriceRule = {
  id: string
  scope: 'global' | 'category' | 'district' | 'catalog'
  category_id: number | null
  district_id: number | null
  catalog_id: string | null
  fixed_amount: string | number
  priority: number
  active: boolean
  effective_from: string
}

export type UrgencyRule = {
  id: string
  urgency_level: 'sos' | 'today'
  multiplier: string | number
  active: boolean
}

type Opcao = { id: number | string; name: string }

export default async function PrecosPage() {
  const session = await verifySession()
  if (!['admin', 'superadmin'].includes(session.role || '')) redirect('/entrar')

  const ruleRes = await db.query(`
    select id, base_fee, per_km, included_km, min_fee, max_fee, road_factor, priority
      from pricing_rules
     where scope = 'global' and kind = 'travel' and active
     order by priority desc
     limit 1
  `)

  const catalogRes = await db.query(`
    select s.id, s.category_id, c.name as category_name, s.name, s.slug, s.description,
           s.pricing_mode, s.fulfillment_mode, s.fixed_labor_amount, s.min_labor,
           s.max_labor, s.duration_min, s.parts_included, s.active, s.sort_order
      from service_catalog s
      join categories c on c.id = s.category_id
     order by c.name, s.sort_order, s.name
  `)

  const faultsRes = await db.query(`
    select f.id, f.category_id, c.name as category_name, f.slug, f.label,
           f.price, f.active, f.sort_order
      from service_faults f
      join categories c on c.id = f.category_id
     order by c.name, f.sort_order, f.label
  `)

  const rulesRes = await db.query(`
    select id, scope, category_id, district_id, catalog_id, fixed_amount,
           priority, active, effective_from
      from pricing_rules
     where kind = 'service'
     order by
       case scope when 'global' then 0 when 'category' then 1
                  when 'district' then 2 when 'catalog' then 3 else 4 end,
       priority desc, effective_from desc
  `)

  const urgencyRes = await db.query(`
    select id, urgency_level, multiplier, active
      from pricing_rules
     where kind = 'urgency' and scope = 'global'
     order by priority desc
  `)

  const categoriesRes = await db.query(`
    select id, name from categories where is_active order by name
  `)

  const districtsRes = await db.query(`
    select id, name from districts order by name
  `)

  return (
    <div className="p-8 max-w-6xl mx-auto bg-gray-50 min-h-screen">
      <Toaster position="top-right" richColors />
      <div className="mb-4">
        <VoltarDashboard href={session.role === 'superadmin' ? '/superadmin' : '/tickets'} />
      </div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Preços da plataforma</h1>
          <p className="text-gray-500">
            Cria e altera serviços, avarias, preços fixos por área e deslocação. Tudo vem destas tabelas — sem deploy e sem valores escritos à mão nas apps.
          </p>
        </div>
        <Link href="/configuracoes" className="text-sm font-bold text-blue-700 hover:underline">
          Outras configurações →
        </Link>
      </div>

      <PrecosClient
        rule={ruleRes.rows[0] as TravelRule | undefined}
        catalog={catalogRes.rows as CatalogPrice[]}
        faults={faultsRes.rows as FaultPrice[]}
        rules={rulesRes.rows as ServicePriceRule[]}
        urgency={urgencyRes.rows as UrgencyRule[]}
        categories={categoriesRes.rows as Opcao[]}
        districts={districtsRes.rows as Opcao[]}
      />
    </div>
  )
}
