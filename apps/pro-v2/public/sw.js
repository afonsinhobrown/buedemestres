// Service worker das apps web (PWA). O âmbito é o da própria app
// (/apps/cliente-v2 ou /apps/pro-v2). Não guarda nada em cache.
const BASE = self.registration.scope.replace(/\/$/, '')

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch {
    payload = {}
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'Bué de Mestres', {
      body: payload.body || 'Tens uma nova atualização.',
      icon: `${BASE}/icons/icon-192.png`,
      data: { url: payload.url, ...(payload.data || {}) },
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const data = event.notification.data || {}
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((c) => {
        const path = c.url.split(/[?#]/)[0]
        return path === BASE || path.startsWith(`${BASE}/`)
      })
      if (open) {
        await open.focus()
        open.postMessage({ type: 'push-open', data })
        return
      }
      await self.clients.openWindow(`${BASE}?push=${encodeURIComponent(JSON.stringify(data))}`)
    })()
  )
})
