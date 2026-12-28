import React from 'react'
import Link from 'next/link'
import { logoutAction } from '@/app/actions/auth'
import { verifySession } from '@/lib/session'

const ADMIN_NAV = [
  { href: '/utilizadores', label: 'Utilizadores' },
  { href: '/verificacoes', label: 'Verificações KYC' },
  { href: '/empresas', label: 'Empresas' },
  { href: '/precos', label: 'Preços' },
  { href: '/configuracoes', label: 'Configurações' },
  { href: '/pagamentos', label: 'Pagamentos' },
  { href: '/saques', label: 'Saques dos mestres' },
  { href: '/relatorios', label: 'Relatórios' },
  { href: '/tickets', label: 'Tickets' },
  { href: '/ocorrencias', label: 'Ocorrências' },
  { href: '/notificacoes-enviadas', label: 'Notificações enviadas' },
]

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await verifySession()
  const dashboardHref = session.role === 'superadmin' ? '/superadmin' : '/tickets'

  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-gray-900 text-white px-4 py-2 flex justify-between items-center gap-3 text-xs sm:text-sm font-bold shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href={dashboardHref}
            className="shrink-0 rounded-lg bg-white px-3 py-1 text-xs font-bold text-gray-900 transition-colors hover:bg-gray-200"
          >
            ← Dashboard
          </Link>
          <span className="truncate">ÁREA ADMINISTRATIVA · Bué de Mestres</span>
        </div>
        <form action={logoutAction}>
          <button
            type="submit"
            aria-label="Terminar sessão"
            className="rounded border border-white/40 bg-white/10 px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-white hover:text-gray-900"
          >
            Sair
          </button>
        </form>
      </div>
      <nav className="sticky top-0 z-20 flex gap-1 overflow-x-auto border-b border-gray-200 bg-white px-4 py-2 shadow-sm">
        <Link
          href={dashboardHref}
          className="whitespace-nowrap rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-gray-700"
        >
          Dashboard
        </Link>
        {ADMIN_NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-bold text-gray-700 transition-colors hover:bg-gray-100"
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  )
}
