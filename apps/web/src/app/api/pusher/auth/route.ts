import { NextResponse } from 'next/server'
import { pusherServer } from '@/lib/pusher'
import { requireApiActor, requireJobAccess } from '@/lib/api-auth'

// Autoriza a assinatura de canais privados do Pusher.
//  - private-job-<id>: só o cliente ou o mestre do serviço.
//  - private-provider-<id>: só o próprio mestre.
export async function POST(request: Request) {
  const pusher = pusherServer()
  if (!pusher) return NextResponse.json({ error: 'Pusher não configurado' }, { status: 503 })

  const form = await request.clone().formData().catch(() => null)
  const socketId = String(form?.get('socket_id') || '')
  const channel = String(form?.get('channel_name') || '')
  if (!socketId || !channel) return NextResponse.json({ error: 'Pedido inválido' }, { status: 400 })

  const job = channel.match(/^private-job-([0-9a-f-]{36})$/i)
  if (job) {
    const access = await requireJobAccess(request, job[1], 'either')
    if (access.response) return access.response
    return NextResponse.json(pusher.authorizeChannel(socketId, channel))
  }

  const provider = channel.match(/^private-provider-([0-9a-f-]{36})$/i)
  if (provider) {
    const auth = await requireApiActor(request)
    if (!auth.actor) return auth.response
    if (auth.actor.userId !== provider[1]) {
      return NextResponse.json({ error: 'Sem permissão' }, { status: 403 })
    }
    return NextResponse.json(pusher.authorizeChannel(socketId, channel))
  }

  return NextResponse.json({ error: 'Canal desconhecido' }, { status: 403 })
}
