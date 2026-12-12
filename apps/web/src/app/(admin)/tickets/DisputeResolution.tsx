'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { resolveDispute } from './actions'

export function DisputeResolution({ ticketNumber }: { ticketNumber: string }) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [valorMestre, setValorMestre] = useState('')

  async function handle(action: 'release' | 'refund' | 'split') {
    const valor = Number(valorMestre.replace(',', '.'))
    if (action === 'split' && !(valor > 0)) {
      toast.error('Indica quanto o mestre recebe (ex.: a deslocação).')
      return
    }
    setIsSubmitting(true)
    const res = await resolveDispute(ticketNumber, action, action === 'split' ? valor : undefined)
    setIsSubmitting(false)
    if (res.error) {
      toast.error(res.error)
    } else {
      toast.success(
        action === 'release'
          ? 'Pagamento libertado ao mestre.'
          : action === 'split'
            ? `MT ${valor} ao mestre; o resto foi devolvido ao cliente.`
            : 'Pagamento reembolsado ao cliente.'
      )
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => handle('refund')}
          disabled={isSubmitting}
          className="bg-red-100 hover:bg-red-200 text-red-700 px-4 py-2 rounded-lg font-bold text-sm disabled:opacity-50"
        >
          Reembolsar cliente
        </button>
        <button
          onClick={() => handle('release')}
          disabled={isSubmitting}
          className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg font-bold text-sm disabled:opacity-50"
        >
          Libertar pagamento ao mestre
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-slate-600">Dividir: mestre recebe MT</span>
        <input
          inputMode="decimal"
          value={valorMestre}
          onChange={(e) => setValorMestre(e.target.value)}
          placeholder="ex.: 650"
          className="w-28 rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <button
          onClick={() => handle('split')}
          disabled={isSubmitting}
          className="bg-amber-500 hover:bg-amber-600 text-white px-4 py-2 rounded-lg font-bold text-sm disabled:opacity-50"
        >
          Pagar parte e devolver o resto
        </button>
      </div>
    </div>
  )
}
