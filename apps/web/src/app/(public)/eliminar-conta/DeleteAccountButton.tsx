'use client'

import { useState } from 'react'

export default function DeleteAccountButton() {
  const [step, setStep] = useState<'idle' | 'confirm' | 'working' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)

  async function handleDelete() {
    setStep('working')
    setError(null)
    try {
      const res = await fetch('/api/account/delete', { method: 'POST' })
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string }
      if (!res.ok || !data.ok) {
        setError(data.error || 'Não foi possível eliminar a conta.')
        setStep('confirm')
        return
      }
      setStep('done')
    } catch {
      setError('Sem ligação. Tenta novamente.')
      setStep('confirm')
    }
  }

  if (step === 'done') {
    return (
      <p className="rounded-xl bg-green-50 p-4 text-sm font-semibold text-green-800">
        A tua conta foi eliminada. Obrigado por teres usado a Bué de Mestres.
      </p>
    )
  }

  if (step === 'idle') {
    return (
      <button
        type="button"
        onClick={() => setStep('confirm')}
        className="rounded-xl bg-red-600 px-5 py-3 text-sm font-bold text-white hover:bg-red-700"
      >
        Eliminar a minha conta
      </button>
    )
  }

  return (
    <div className="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-semibold text-red-800">
        Tens a certeza? Esta acção não pode ser desfeita e perdes o acesso à conta e ao saldo da carteira.
      </p>
      {error && <p className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-3">
        <button
          type="button"
          disabled={step === 'working'}
          onClick={handleDelete}
          className="rounded-xl bg-red-600 px-5 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-60"
        >
          {step === 'working' ? 'A eliminar…' : 'Sim, eliminar'}
        </button>
        <button
          type="button"
          disabled={step === 'working'}
          onClick={() => {
            setStep('idle')
            setError(null)
          }}
          className="rounded-xl border bg-white px-5 py-2 text-sm font-semibold text-gray-700"
        >
          Cancelar
        </button>
      </div>
    </div>
  )
}
