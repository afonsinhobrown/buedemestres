import { apiFetch } from './api'
import { supabase } from './supabase'

const APP_BASE = '/apps/cliente-v2'

export type WebPushState = 'unsupported' | 'prompt' | 'denied' | 'granted'

export function getWebPushState(): WebPushState {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return 'unsupported'
  }
  return Notification.permission === 'default' ? 'prompt' : Notification.permission
}

function decodeKey(value: string) {
  const base64 = (value + '='.repeat((4 - (value.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

async function getRegistration(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(`${APP_BASE}/sw.js`, {
    scope: APP_BASE,
  })
  const worker = registration.installing || registration.waiting
  if (!registration.active && worker) {
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (worker.state === 'activated') resolve()
        if (worker.state === 'redundant') reject(new Error('Service worker não ativado.'))
      }
      worker.addEventListener('statechange', check)
      check()
    })
  }
  return registration
}

async function subscribe(): Promise<string> {
  const response = await apiFetch('/api/push/public-key')
  const { key } = await response.json()
  if (!key) throw new Error('As notificações ainda não estão configuradas no servidor.')

  const registration = await getRegistration()
  const options = { userVisibleOnly: true, applicationServerKey: decodeKey(key) }
  let subscription: PushSubscription
  try {
    subscription = await registration.pushManager.subscribe(options)
  } catch (error) {
    // Subscrição antiga com outra chave VAPID: remove e volta a subscrever.
    const old = await registration.pushManager.getSubscription()
    if (!old) throw error
    await old.unsubscribe()
    subscription = await registration.pushManager.subscribe(options)
  }

  const {
    data: { session },
  } = await supabase.auth.getSession()
  if (!session?.user?.id) throw new Error('Entra na tua conta primeiro.')

  const { endpoint, keys } = subscription.toJSON()
  // A base guarda uma subscrição por perfil e plataforma: fica a última app web usada.
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      profile_id: session.user.id,
      platform: 'web',
      endpoint,
      p256dh: keys?.p256dh,
      auth: keys?.auth,
      user_agent: navigator.userAgent,
    },
    { onConflict: 'profile_id,platform' }
  )
  if (error) throw error
  return subscription.endpoint
}

/** Renova a subscrição sem nunca pedir permissão (o iOS exige um toque). */
export async function registerPushToken(): Promise<string | null> {
  if (getWebPushState() !== 'granted') return null
  try {
    return await subscribe()
  } catch (error: any) {
    console.warn('Erro ao registar push web:', error?.message || error)
    return null
  }
}

/** Chamar directamente num toque do utilizador. */
export async function enableWebPush(): Promise<WebPushState> {
  const permission = await Notification.requestPermission()
  if (permission === 'granted') await subscribe()
  return getWebPushState()
}

export async function unregisterPushToken(): Promise<void> {
  if (getWebPushState() === 'unsupported') return
  try {
    const registration = await navigator.serviceWorker.getRegistration(APP_BASE)
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return
    const {
      data: { session },
    } = await supabase.auth.getSession()
    if (session?.user?.id) {
      await supabase
        .from('push_subscriptions')
        .delete()
        .eq('profile_id', session.user.id)
        .eq('endpoint', subscription.endpoint)
    }
    await subscription.unsubscribe()
  } catch (error) {
    console.warn('Erro ao remover push web:', error)
  }
}
