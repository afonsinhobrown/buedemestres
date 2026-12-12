import { router } from 'expo-router'
import { supabase } from './supabase'
import { Alert } from './alertCompat'

/**
 * Cadastro do mestre: dados pessoais, serviços que presta e documentos (BI + selfie).
 * Até ao fim de Fevereiro de 2027 (período grátis) o mestre aceita pedidos sem
 * o cadastro completo e recebe um lembrete diário (migration 0306). Depois,
 * o cadastro volta a ser obrigatório para aceitar. A regra vive na base de dados.
 */
export type RegistrationStatus = {
  personal: boolean
  services: boolean
  documents: boolean
  documents_status: 'none' | 'pending' | 'approved' | 'rejected'
  /** Pode aceitar pedidos (cadastro completo ou período grátis). */
  complete: boolean
  /** Cadastro realmente completo. */
  registration_complete?: boolean
  /** O cadastro já é obrigatório para aceitar. */
  required?: boolean
  /** Data a partir da qual passa a ser obrigatório (ISO). */
  required_from?: string
}

export const EMPTY_STATUS: RegistrationStatus = {
  personal: false,
  services: false,
  documents: false,
  documents_status: 'none',
  complete: false,
}

export async function fetchRegistrationStatus(): Promise<RegistrationStatus | null> {
  const { data, error } = await supabase.rpc('provider_registration_status')
  if (error) {
    console.warn('[cadastro] estado:', error.message)
    return null
  }
  const status = { ...EMPTY_STATUS, ...(data as Partial<RegistrationStatus>) }
  if (status.registration_complete === undefined) status.registration_complete = status.complete
  return status
}

/** Último dia em que o cadastro ainda é opcional, ex.: "28 de fevereiro de 2027". */
export function ultimoDiaOpcional(status: RegistrationStatus | null): string | null {
  if (!status?.required_from || status.required) return null
  const fim = new Date(new Date(status.required_from).getTime() - 24 * 3600 * 1000)
  if (!Number.isFinite(fim.getTime())) return null
  return fim.toLocaleDateString('pt-PT', { day: 'numeric', month: 'long', year: 'numeric' })
}

function emFalta(status: RegistrationStatus): string {
  const falta = [
    !status.personal && 'dados pessoais',
    !status.services && 'serviços que prestas',
    !status.documents && 'documentos (BI e selfie)',
  ].filter(Boolean)
  return falta.length ? falta.join(', ') : 'cadastro'
}

/**
 * Lembrete diário: o servidor cria uma notificação 'registration_reminder' por
 * dia (às 9h). Se houver uma por ler das últimas 24 h, pergunta ao mestre
 * "Completar agora" ou "Completar depois" e marca-a como lida.
 */
export async function maybeShowDailyRegistrationReminder(status: RegistrationStatus | null) {
  if (!status || status.registration_complete) return
  const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString()
  const { data } = await supabase
    .from('notifications')
    .select('id')
    .eq('type', 'registration_reminder')
    .is('read_at', null)
    .gte('created_at', desde)
    .order('created_at', { ascending: false })
    .limit(1)
  const lembrete = data?.[0]
  if (!lembrete) return

  const marcarLido = () =>
    supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('type', 'registration_reminder')
      .is('read_at', null)
      .then(() => undefined)

  const ate = ultimoDiaOpcional(status)
  Alert.alert(
    'Completa o teu cadastro',
    `Falta: ${emFalta(status)}.` +
      (ate
        ? `\n\nAté ${ate} podes aceitar pedidos sem o cadastro completo. Depois disso passa a ser obrigatório.`
        : '\n\nSem o cadastro completo não podes aceitar pedidos.'),
    [
      { text: 'Completar depois', style: 'cancel', onPress: () => void marcarLido() },
      {
        text: 'Completar agora',
        onPress: () => {
          void marcarLido()
          router.push('/cadastro')
        },
      },
    ]
  )
}

export function isRegistrationError(err: unknown): boolean {
  const msg = String((err as { message?: string } | null)?.message || err || '')
  return msg.includes('registration_incomplete')
}

export function promptCompleteRegistration() {
  Alert.alert(
    'Completa o teu cadastro',
    'Para aceitar pedidos tens de completar o cadastro: dados pessoais, serviços que prestas e documentos (BI e selfie).',
    [
      { text: 'Completar depois', style: 'cancel' },
      { text: 'Completar agora', onPress: () => router.push('/cadastro') },
    ]
  )
}

/** Devolve true se pode aceitar; caso contrário mostra o aviso e devolve false. */
export async function ensureRegistrationComplete(): Promise<boolean> {
  const status = await fetchRegistrationStatus()
  // Se a verificação falhar por rede, deixa a base de dados decidir.
  if (!status || status.complete) return true
  promptCompleteRegistration()
  return false
}
