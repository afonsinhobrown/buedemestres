import { router } from 'expo-router'
import { supabase } from './supabase'
import { Alert } from './alertCompat'

/**
 * Cadastro do mestre.
 * O mestre pode usar a app, mas só aceita pedidos depois de completar:
 * dados pessoais, serviços que presta e documentos (BI + selfie).
 * A regra é aplicada na base de dados (migration 0295); aqui só mostramos o estado.
 */
export type RegistrationStatus = {
  personal: boolean
  services: boolean
  documents: boolean
  documents_status: 'none' | 'pending' | 'approved' | 'rejected'
  complete: boolean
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
  return { ...EMPTY_STATUS, ...(data as Partial<RegistrationStatus>) }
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
      { text: 'Depois', style: 'cancel' },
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
