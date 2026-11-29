import React from 'react'
import Link from 'next/link'
import { logoutAction } from '@/app/actions/auth'

const ADMIN_NAV = [
  { href: '/tickets', label: 'Tickets' },
  { href: '/utilizadores', label: 'Utilizadores' },
  { href: '/verificacoes', label: 'Verificações KYC' },
  { href: '/empresas', label: 'Empresas' },
  { href: '/precos', label: 'Preços' },
  { href: '/configuracoes', label: 'Configurações' },
  { href: '/pagamentos', label: 'Pagamentos' },
  { href: '/relatorios', label: 'Relatórios' },
]

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50">
      <div className="bg-gray-900 text-white px-4 py-2 flex justify-between items-center gap-3 text-xs sm:text-sm font-bold shadow-sm">
        <span>ÁREA ADMINISTRATIVA · Bué de Mestres</span>
        <form action={logoutAction}>
          <button
            type="submit"
            className="rounded border border-white/30 px-2 py-1 text-xs font-bold text-white transition-colors hover:bg-white/10"
          >
            Terminar sessão
          </button>
        </form>
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-gray-200 bg-white px-4 py-2 shadow-sm">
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
