export const SYNTHETIC_EMAIL_DOMAIN = 'sememail.buedemestres.com'

export function normalizarTelemovel(valor: string | null | undefined): string | null {
  const digitos = String(valor ?? '').replace(/\D/g, '')

  let core = digitos
  if (core.length === 12 && core.startsWith('258')) {
    core = core.slice(3)
  } else if (core.length === 10 && core.startsWith('0')) {
    core = core.slice(1)
  }

  if (!/^8\d{8}$/.test(core)) return null

  return `+258${core}`
}

export function emailSinteticoPorTelemovel(valor: string | null | undefined): string | null {
  const telefone = normalizarTelemovel(valor)
  if (!telefone) return null
  return `tel-${telefone.replace(/\D/g, '')}@${SYNTHETIC_EMAIL_DOMAIN}`
}
