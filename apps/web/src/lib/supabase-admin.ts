import 'server-only'
import { createClient } from '@supabase/supabase-js'

function deriveSupabaseUrl(): string | null {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL) return process.env.NEXT_PUBLIC_SUPABASE_URL
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL
  const databaseUrl = process.env.DATABASE_URL
  if (!databaseUrl) return null
  const match = databaseUrl.match(/postgres\.([a-z0-9]+)\./)
  if (!match) return null
  return `https://${match[1]}.supabase.co`
}

const SUPABASE_URL =
  deriveSupabaseUrl() || 'https://mhipgiiwcsuhtsnbpttv.supabase.co'

export function getSupabaseServiceKey(): string | null {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    null
  )
}

export function getSupabaseAdmin() {
  const serviceKey = getSupabaseServiceKey()
  if (!serviceKey) return null

  return createClient(SUPABASE_URL, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}
