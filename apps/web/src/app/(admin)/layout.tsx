import React from 'react'
import { logoutAction } from '@/app/actions/auth'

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
      {children}
    </div>
  )
}
