import { supabase } from './supabase'

// State is intentionally not persisted: choosing "Completar depois" only skips
// the reminder until the next access (new launch or app returning to foreground).
let dismissedForSession = false

export function isKycReminderDismissed(): boolean {
  return dismissedForSession
}

export function dismissKycReminder(): void {
  dismissedForSession = true
}

export function resetKycReminder(): void {
  dismissedForSession = false
}

export function hasTemporaryAccess(profile: unknown): boolean {
  const until = (profile as { temporary_access_until?: string | null } | null)
    ?.temporary_access_until
  if (!until) return false
  const timestamp = new Date(until).getTime()
  return Number.isFinite(timestamp) && timestamp > Date.now()
}

export async function kycDocumentsComplete(providerId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from('verification_documents')
    .select('front_path, selfie_path, status')
    .eq('provider_id', providerId)
    .order('created_at', { ascending: false })
    .limit(1)

  if (error) return false

  const document = data?.[0] as
    | { front_path?: string | null; selfie_path?: string | null; status?: string | null }
    | undefined

  return Boolean(
    document?.front_path &&
      document?.selfie_path &&
      document?.status !== 'rejected'
  )
}
