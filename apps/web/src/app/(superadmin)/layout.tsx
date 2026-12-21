import React from 'react';
import Link from 'next/link';
import { logoutAction } from '@/app/actions/auth';

const NAV = [
  { href: '/superadmin', label: 'Dashboard' },
  { href: '/superadmin/financeiro', label: 'Financeiro' },
  { href: '/superadmin/pagamentos-aprovacao', label: 'Pagamentos por Aprovação' },
  { href: '/superadmin/socios', label: 'Sócios' },
  { href: '/superadmin/promocoes', label: 'Promoções' },
  { href: '/notificacoes-enviadas', label: 'Notificações enviadas' },
  { href: '/superadmin/equipa', label: 'Equipa' },
  { href: '/superadmin/aprovacoes', label: 'Aprovações' },
  { href: '/verificacoes', label: 'Verificações KYC' },
  { href: '/utilizadores', label: 'Utilizadores' },
  { href: '/superadmin/auditoria', label: 'Auditoria' },
  { href: '/configuracoes', label: 'Configurações' },
  { href: '/precos', label: 'Preços da plataforma' },
  { href: '/empresas', label: 'Empresas' },
  { href: '/tickets', label: 'Tickets / Apoio' },
];

export default function SuperadminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <div className="bg-[#8B0000] text-white px-4 py-2 flex justify-between items-center gap-3 text-xs sm:text-sm font-bold shadow-md relative z-10">
        <span>⚠️ MODO SUPERADMIN — Acesso Nível 5</span>
        <div className="flex items-center gap-3 shrink-0">
          <Link
            href="/superadmin"
            className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-[#8B0000] transition-colors hover:bg-gray-100"
          >
            ← Dashboard
          </Link>
          <span className="hidden sm:inline">Bué de Mestres · Gestão</span>
          <form action={logoutAction}>
            <button
              type="submit"
              aria-label="Terminar sessão"
              className="rounded border border-white/40 bg-white/10 px-3 py-1 text-xs font-bold text-white transition-colors hover:bg-white hover:text-[#8B0000]"
            >
              Sair
            </button>
          </form>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <aside className="hidden md:flex w-64 bg-gray-900 text-gray-300 flex-col shrink-0">
          <div className="p-6 font-bold text-white text-xl border-b border-gray-800">
            Bué de Mestres
          </div>
          <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="block p-3 hover:bg-gray-800 rounded text-sm">
                {item.label}
              </a>
            ))}
            <Link href="/pro/perfil" className="block p-3 hover:bg-gray-800 rounded text-sm text-yellow-500 font-medium">
              Ver Como Utilizador
            </Link>
          </nav>
        </aside>

        <div className="flex-1 flex flex-col overflow-hidden">
          <nav className="md:hidden sticky top-0 z-20 flex gap-2 overflow-x-auto bg-gray-900 text-gray-200 px-3 py-2">
            {NAV.map((item) => (
              <a key={item.href} href={item.href} className="whitespace-nowrap px-3 py-1.5 rounded-full bg-gray-800 text-xs font-semibold">
                {item.label}
              </a>
            ))}
          </nav>
          <main className="flex-1 overflow-y-auto">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
