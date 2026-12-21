export type JobPaymentStatus =
  | 'pending_payment'
  | 'held'
  | 'released'
  | 'refunded'
  | 'partially_refunded'
  | 'disputed'
  | 'failed'

/**
 * Uma falha só pode ser registada enquanto o pagamento ainda não foi retido.
 * Assim, uma resposta tardia de "failed" nunca desfaz um "held" já confirmado.
 */
export function canFailPayment(status: string): boolean {
  return status === 'pending_payment'
}

/**
 * A confirmação pode chegar depois de uma falha (corrida webhook/polling):
 * nesse caso o pagamento é promovido de `failed` para `held`.
 */
export function canConfirmPayment(status: string): boolean {
  return status === 'pending_payment' || status === 'failed'
}

/** Um pagamento em processamento só pode falhar depois de 10 minutos. */
export const PAYMENT_PROCESSING_GRACE_MINUTES = 10

export function canFailPaymentAfterGrace(
  status: string,
  createdAt: string | Date | null | undefined,
  now: number = Date.now()
): boolean {
  if (!createdAt) return false
  const created = createdAt instanceof Date ? createdAt.getTime() : new Date(createdAt).getTime()
  if (!Number.isFinite(created)) return false
  return (
    canFailPayment(status) &&
    now - created >= PAYMENT_PROCESSING_GRACE_MINUTES * 60 * 1000
  )
}
