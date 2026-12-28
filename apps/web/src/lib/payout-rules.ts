const PAYOUT_SENDERS: ReadonlySet<string> = new Set(['superadmin', 'admin', 'finance']);

/** Quem pode enviar saques aos mestres. Ligar/desligar a aprovação é só do superadmin. */
export function canSendPayouts(role: string | null | undefined): boolean {
  return PAYOUT_SENDERS.has(String(role || ''));
}

/**
 * A recusa é culpa da plataforma (chave sem permissão, sem saldo, limite de
 * pedidos) e não dos dados do mestre: o saque deve ficar pendente.
 */
export function isPlatformFault(status: number, message: string): boolean {
  return [401, 402, 403, 429].includes(status) || /insufficient|insuficiente/i.test(message);
}

type Destination = {
  provider_id: string;
  method: string;
  msisdn: string | null;
  account_name: string | null;
  bank_name: string | null;
  account_number: string | null;
};

/** Junta os saques do mesmo mestre para a mesma conta num só pagamento. */
export function groupByDestination<T extends Destination>(rows: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = JSON.stringify([
      row.provider_id, row.method, row.msisdn, row.account_name, row.bank_name, row.account_number,
    ]);
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()];
}
