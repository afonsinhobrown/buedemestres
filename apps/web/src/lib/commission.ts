/**
 * Regras de comissão partilhadas entre o cálculo do charge e os defaults.
 * A plataforma nunca pode ficar a zero por configuração acidental.
 */

export const COMMISSION_DEFAULTS = {
  normal: 0.2,
  trial: 0.1,
} as const;

export function positiveRate(value: unknown, fallback: number): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 && num <= 1 ? num : fallback;
}

export function resolveCommissionRate(
  rates: { commissionRate: number; trialCommissionRate: number },
  trialEligible: boolean
): number {
  return trialEligible
    ? positiveRate(rates.trialCommissionRate, COMMISSION_DEFAULTS.trial)
    : positiveRate(rates.commissionRate, COMMISSION_DEFAULTS.normal);
}
