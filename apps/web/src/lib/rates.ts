import { COMMISSION_DEFAULTS, positiveRate } from '@/lib/commission';
import { db } from '@/lib/db';

export type PlatformRates = {
  commissionRate: number;
  trialDays: number;
  trialServices: number;
  trialCommissionRate: number;
  loyaltyClientThreshold: number;
  loyaltyDiscountPct: number;
  /** Até esta data (exclusiva) os mestres não pagam comissão nem precisam de saldo. */
  masterFeesFreeUntil: string | null;
  masterFeesWaived: boolean;
};

// Período grátis para mestres: até 28 Fev 2027 inclusive (hora de Maputo).
export const MASTER_FEES_FREE_UNTIL_DEFAULT = '2027-03-01T00:00:00+02:00';

const DEFAULTS: PlatformRates = {
  commissionRate: COMMISSION_DEFAULTS.normal,
  trialDays: 15,
  trialServices: 5,
  trialCommissionRate: COMMISSION_DEFAULTS.trial,
  loyaltyClientThreshold: 11,
  loyaltyDiscountPct: 10,
  masterFeesFreeUntil: MASTER_FEES_FREE_UNTIL_DEFAULT,
  masterFeesWaived: Date.now() < new Date(MASTER_FEES_FREE_UNTIL_DEFAULT).getTime(),
};

export async function getPlatformRates(): Promise<PlatformRates> {
  try {
    const { rows } = await db.query<{ key: string; value: unknown }>(
      `select key, value from app_settings where key in (
         'commission_rate','trial_days','trial_services','trial_commission_rate',
         'loyalty_client_threshold','loyalty_discount_pct','master_fees_free_until'
       )`
    );
    const map = new Map(rows.map((row) => [row.key, row.value]));
    const num = (key: string, fallback: number) => {
      const value = Number(map.get(key));
      return Number.isFinite(value) ? value : fallback;
    };
    const freeRaw = map.get('master_fees_free_until');
    const freeUntil = typeof freeRaw === 'string' && freeRaw ? freeRaw : null;
    const freeTime = freeUntil ? new Date(freeUntil).getTime() : NaN;
    return {
      masterFeesFreeUntil: freeUntil,
      masterFeesWaived: Number.isFinite(freeTime) && Date.now() < freeTime,
      commissionRate: positiveRate(map.get('commission_rate'), DEFAULTS.commissionRate),
      trialDays: num('trial_days', DEFAULTS.trialDays),
      trialServices: num('trial_services', DEFAULTS.trialServices),
      trialCommissionRate: positiveRate(map.get('trial_commission_rate'), DEFAULTS.trialCommissionRate),
      loyaltyClientThreshold: num('loyalty_client_threshold', DEFAULTS.loyaltyClientThreshold),
      loyaltyDiscountPct: num('loyalty_discount_pct', DEFAULTS.loyaltyDiscountPct),
    };
  } catch {
    return DEFAULTS;
  }
}
