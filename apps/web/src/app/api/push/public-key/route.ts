import { NextResponse } from 'next/server'

export const dynamic = 'force-dynamic'

// Chave VAPID pública: as apps web são ficheiros estáticos e lêem-na daqui.
export function GET() {
  return NextResponse.json({ key: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null })
}
