import { supabase } from './supabase';

export type PlatformRates = {
  trialServices: number;
  trialDays: number;
  commissionRate: number;
  trialCommissionRate: number;
  loyaltyClientThreshold: number;
  loyaltyDiscountPct: number;
  /** Período grátis: sem comissão nem saldo mínimo até esta data (exclusiva). */
  masterFeesFreeUntil: string | null;
  masterFeesWaived: boolean;
};

export async function loadPlatformRates(): Promise<PlatformRates> {
  const { data } = await supabase
    .from('app_settings')
    .select('key, value')
    .in('key', [
      'trial_services',
      'trial_days',
      'commission_rate',
      'trial_commission_rate',
      'loyalty_client_threshold',
      'loyalty_discount_pct',
      'master_fees_free_until',
    ]);
  const map = new Map((data || []).map((row: any) => [row.key, row.value]));
  const num = (key: string, fallback: number) => {
    const value = Number(map.get(key));
    return Number.isFinite(value) ? value : fallback;
  };
  const freeRaw = map.get('master_fees_free_until');
  const freeUntil = typeof freeRaw === 'string' && freeRaw ? freeRaw : null;
  const freeTime = freeUntil ? new Date(freeUntil).getTime() : NaN;
  const waived = Number.isFinite(freeTime) && Date.now() < freeTime;
  return {
    masterFeesFreeUntil: freeUntil,
    masterFeesWaived: waived,
    trialServices: num('trial_services', 5),
    trialDays: num('trial_days', 15),
    commissionRate: waived ? 0 : num('commission_rate', 0.2),
    trialCommissionRate: waived ? 0 : num('trial_commission_rate', 0),
    loyaltyClientThreshold: num('loyalty_client_threshold', 11),
    loyaltyDiscountPct: num('loyalty_discount_pct', 10),
  };
}

/** Último dia grátis, por extenso (ex.: "28 de Fevereiro de 2027"). */
export function ultimoDiaGratis(freeUntil: string | null): string {
  if (!freeUntil) return '';
  const fim = new Date(new Date(freeUntil).getTime() - 1);
  const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  const maputo = new Date(fim.getTime() + 2 * 3600 * 1000);
  return `${maputo.getUTCDate()} de ${meses[maputo.getUTCMonth()]} de ${maputo.getUTCFullYear()}`;
}
