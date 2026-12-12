import 'server-only'

/** Mensagens das funções create_job_incident / provider_withdraw_job. */
export const INCIDENT_ERRORS: Record<string, string> = {
  job_not_found: 'Trabalho não encontrado.',
  forbidden: 'Sem permissão para este trabalho.',
  invalid_kind: 'Tipo de ocorrência inválido.',
  description_too_short: 'Descreve a situação (pelo menos 10 caracteres).',
  cannot_withdraw: 'Este serviço já não pode ser desistido.',
  payment_not_held: 'Só é possível desistir de um serviço pago e ainda em curso.',
}

export const CLIENT_INCIDENT_KINDS = [
  'off_platform_payment',
  'provider_abandoned',
  'provider_no_show',
  'identity_mismatch',
  'abuse',
  'other',
] as const

export const PROVIDER_INCIDENT_KINDS = [
  'off_platform_payment',
  'client_no_show',
  'client_refused_payment',
  'abuse',
  'other',
] as const

export const INCIDENT_LABELS: Record<string, string> = {
  off_platform_payment: 'Pagamento fora da plataforma',
  suspected_off_platform: 'Suspeita de pagamento por fora (sistema)',
  provider_withdrew: 'Mestre desistiu',
  provider_abandoned: 'Mestre não fez o serviço após diagnóstico',
  provider_no_show: 'Mestre não apareceu',
  identity_mismatch: 'Mestre diferente do atribuído',
  client_no_show: 'Cliente ausente',
  client_refused_payment: 'Cliente recusou pagar pela app',
  abuse: 'Comportamento abusivo',
  other: 'Outro',
}
