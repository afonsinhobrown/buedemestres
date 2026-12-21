import { useEffect, useRef } from 'react'
import { Slot, router, usePathname } from 'expo-router'
import * as Notifications from 'expo-notifications'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { View, StyleSheet, AppState, Platform, Linking } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAuthStore } from '@/lib/useAuthStore'
import { registerPushToken } from '@/lib/push'
import { BottomNav, type NavItem } from '@/components/v2'
import { colors, shadows } from '@/lib/theme'
import { useDesktopWheelScroll } from '@/lib/desktopScroll'

const queryClient = new QueryClient()

const NAV_ITEMS: NavItem[] = [
  { label: 'Início', icon: '⌂', href: '/' },
  { label: 'Pedidos', icon: '▤', href: '/pedidos' },
  { label: 'Alertas', icon: '◔', href: '/notificacoes' },
  { label: 'Conta', icon: '☺', href: '/perfil' },
]

const MAIN_ROUTES = new Set(['/', '/pedidos', '/notificacoes', '/perfil'])

function routeFromPush(data: any): string | null {
  const d = data || {}
  const direct = [d.route, d.url].find(
    (value: unknown): value is string => typeof value === 'string' && value.startsWith('/')
  )
  const jobId = d.job_id || d.jobId || d.requestId || d.request_id
  const type = String(d.type || '')
  if (jobId) {
    const id = encodeURIComponent(String(jobId))
    if (['price_proposed', 'contra_proposta', 'payment_failed', 'payment_confirmed'].includes(type)) {
      return `/pedido/proposta-preco?jobId=${id}`
    }
    return `/pedido/mestre-a-caminho?jobId=${id}`
  }
  if (direct && direct !== '/notificacoes') return direct
  return direct || '/pedidos'
}

export default function RootLayout() {
  const lastPushRef = useRef<string | null>(null)
  const initialize = useAuthStore((s) => s.initialize)
  const initialized = useAuthStore((s) => s.initialized)
  const session = useAuthStore((s) => s.session)
  const pathname = usePathname()
  const insets = useSafeAreaInsets()
  const showNav = MAIN_ROUTES.has(pathname)

  useDesktopWheelScroll()

  useEffect(() => {
    initialize()
  }, [initialize])

  useEffect(() => {
    if (Platform.OS === 'web') return
    const handleResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return
      const identifier = response.notification.request.identifier
      if (lastPushRef.current === identifier) return
      lastPushRef.current = identifier
      const data = response.notification.request.content.data || {}
      const external = [data.url, data.route].find(
        (value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value)
      )
      if (external) {
        Linking.openURL(external).catch(() => {})
        return
      }
      const route = routeFromPush(data)
      if (route) router.push(route as any)
    }
    const sub = Notifications.addNotificationResponseReceivedListener(handleResponse)
    Notifications.getLastNotificationResponseAsync().then(handleResponse).catch(() => {})
    return () => sub.remove()
  }, [])

  useEffect(() => {
    if (!initialized) return
    const isAuthRoute =
      pathname === '/entrar' ||
      pathname === '/(auth)/entrar' ||
      pathname === '/auth/callback'
    if (!session && !isAuthRoute) router.replace('/entrar')
    if (session && isAuthRoute && pathname !== '/auth/callback') router.replace('/')
  }, [initialized, session, pathname])

  useEffect(() => {
    if (!session?.user?.id) return

    registerPushToken().catch(() => {})

    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') registerPushToken().catch(() => {})
    })

    return () => subscription.remove()
  }, [session?.user?.id])

  return (
    <QueryClientProvider client={queryClient}>
      <View style={styles.stage}>
        <View
          style={[
            styles.frame,
            showNav && {
              paddingBottom: 76 + Math.max(insets.bottom, 10),
            },
          ]}
        >
          <Slot />
          {showNav ? <BottomNav items={NAV_ITEMS} /> : null}
        </View>
      </View>
    </QueryClientProvider>
  )
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: Platform.OS === 'web' ? '#E7EBF1' : colors.paper,
  },
  frame: {
    flex: 1,
    width: '100%',
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.paper,
    ...(Platform.OS === 'web'
      ? {
          maxWidth: 480,
          borderLeftWidth: 1,
          borderRightWidth: 1,
          borderColor: colors.line,
          ...shadows.floating,
        }
      : null),
  },
})
