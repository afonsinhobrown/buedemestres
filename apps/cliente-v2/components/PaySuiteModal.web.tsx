import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native'

interface PaySuiteModalProps {
  visible: boolean
  checkoutUrl: string | null
  onClose: () => void
  title?: string
}

/**
 * Detecta iPhone/iPad/iPod pelo user-agent e também iPadOS 13+, que se
 * apresenta como "MacIntel" mas tem ecrã táctil.
 */
function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  if (/iPad|iPhone|iPod/i.test(ua)) return true
  if (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1) {
    return true
  }
  const uaData = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData
  return Boolean(uaData?.platform && /iOS|iPadOS/i.test(uaData.platform))
}

function parseHttpUrl(raw: string | null): URL | null {
  if (!raw || typeof window === 'undefined') return null
  try {
    const url = new URL(raw, window.location.origin)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
    return url
  } catch {
    return null
  }
}

/**
 * Checkout da PaySuite num overlay com iframe (como no Teka Pay e no DoReMi).
 *
 * No browser fora do iOS o checkout abre dentro da própria aplicação, sem
 * sair da página. No iOS (Safari, Chrome/Firefox iOS e WebViews WebKit)
 * mantém-se o redirecionamento direto: o WebKit limita cookies/storage de
 * terceiros em iframes e alguns fluxos de pagamento (M-Pesa/e-Mola,
 * 3-D Secure, regressos) podem falhar lá dentro. Assim os utilizadores iOS
 * não ficam prejudicados pela alteração.
 */
export function PaySuiteModal({
  visible,
  checkoutUrl,
  onClose,
  title = 'Pagamento Seguro PaySuite',
}: PaySuiteModalProps) {
  const [loaded, setLoaded] = useState(false)
  const [slow, setSlow] = useState(false)
  const iframeRef = useRef<any>(null)
  const parsedCheckout = parseHttpUrl(checkoutUrl)
  const sameOrigin = Boolean(
    parsedCheckout &&
      typeof window !== 'undefined' &&
      parsedCheckout.origin === window.location.origin
  )
  const redirectDirect = isIOSDevice() || sameOrigin

  useEffect(() => {
    if (!visible) return
    setLoaded(false)
    setSlow(false)
  }, [visible, checkoutUrl])

  // iOS e URLs do próprio site: navegação direta na janela principal.
  useEffect(() => {
    if (!visible) return
    const parsed = parseHttpUrl(checkoutUrl)
    if (!parsed) return
    if (isIOSDevice() || parsed.origin === window.location.origin) {
      window.location.assign(parsed.toString())
    }
  }, [visible, checkoutUrl])

  // Bloqueia o scroll do corpo e fecha com Escape enquanto o overlay está aberto.
  useEffect(() => {
    if (!visible || !checkoutUrl || typeof document === 'undefined') return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [visible, checkoutUrl, onClose])

  // Avisa se o checkout estiver a demorar a carregar dentro do iframe.
  useEffect(() => {
    if (!visible || !checkoutUrl || loaded) return
    const timer = window.setTimeout(() => setSlow(true), 12000)
    return () => window.clearTimeout(timer)
  }, [visible, checkoutUrl, loaded])

  if (!checkoutUrl) return null

  const abrirNoutraPagina = () => {
    if (typeof window === 'undefined') return
    window.open(checkoutUrl, '_blank', 'noopener,noreferrer')
  }

  const handleFrameLoad = () => {
    setLoaded(true)
    setSlow(false)
    try {
      const href = iframeRef.current?.contentWindow?.location?.href
      if (!href || href === 'about:blank') return
      const target = new URL(href)
      // A PaySuite regressa ao return_url do nosso site. Quando isso acontece
      // dentro do iframe, fecha-se o overlay e navega-se na janela principal.
      if (target.origin === window.location.origin) {
        window.location.assign(target.toString())
      }
    } catch {
      // Cross-origin: ainda estamos na página da PaySuite.
    }
  }

  return (
    <Modal
      visible={visible}
      animationType="fade"
      transparent={false}
      onRequestClose={onClose}
    >
      {redirectDirect ? (
        <View style={styles.redirectContainer}>
          <ActivityIndicator size="large" color="#F2C94C" />
          <Text style={styles.redirectTitle}>A abrir o pagamento seguro…</Text>
          <Text style={styles.redirectHint}>
            Se não abrir automaticamente, continua no botão abaixo.
          </Text>
          <TouchableOpacity
            style={styles.redirectBtn}
            activeOpacity={0.7}
            onPress={() => {
              const target = parseHttpUrl(checkoutUrl)
              if (target && typeof window !== 'undefined') {
                window.location.assign(target.toString())
              }
            }}
          >
            <Text style={styles.redirectBtnText}>Continuar para o pagamento</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} style={styles.redirectClose}>
            <Text style={styles.redirectCloseText}>Cancelar</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View style={styles.safeArea}>
          <View style={styles.header}>
            <View style={styles.brand}>
              <View style={styles.lockBadge}>
                <Text style={styles.lockIcon}>🔒</Text>
              </View>
              <View style={styles.titleContainer}>
                <Text style={styles.title}>Pagamento seguro</Text>
                <Text style={styles.sub} numberOfLines={1}>
                  {title}
                </Text>
              </View>
            </View>
            <View style={styles.actions}>
              <TouchableOpacity
                onPress={abrirNoutraPagina}
                style={styles.actionBtn}
                activeOpacity={0.7}
              >
                <Text style={styles.actionText}>Abrir noutra página</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={onClose} style={styles.actionBtn} activeOpacity={0.7}>
                <Text style={styles.actionText}>Fechar ✕</Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.webContainer}>
            {!loaded ? (
              <View style={styles.loadingOverlay} pointerEvents="none">
                <ActivityIndicator size="large" color="#F2C94C" />
                <Text style={styles.loadingText}>
                  A carregar janela de pagamento segura...
                </Text>
              </View>
            ) : null}
            <iframe
              ref={iframeRef}
              src={checkoutUrl}
              title={title}
              referrerPolicy="no-referrer-when-downgrade"
              allow="payment; clipboard-write"
              style={{ width: '100%', height: '100%', border: 'none', backgroundColor: '#fff' }}
              onLoad={handleFrameLoad}
            />
          </View>

          <View style={styles.footer}>
            {slow ? (
              <Text style={styles.footerSlow}>
                O checkout está a demorar. Se não aparecer, usa «Abrir noutra página».
              </Text>
            ) : (
              <Text style={styles.footerText}>
                O pagamento é confirmado automaticamente nesta aplicação.
              </Text>
            )}
          </View>
        </View>
      )}
    </Modal>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#09090B',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#18181B',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.1)',
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  lockBadge: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#10B981',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockIcon: {
    fontSize: 15,
  },
  titleContainer: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  sub: {
    color: '#A1A1AA',
    fontSize: 11,
    fontWeight: '500',
    marginTop: 1,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
  },
  actionBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionText: {
    color: '#D4D4D8',
    fontSize: 11,
    fontWeight: '600',
  },
  webContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    position: 'relative',
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 2,
    backgroundColor: '#18181B',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  loadingText: {
    color: '#F5F0E8',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 10,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: '#18181B',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
  },
  footerText: {
    color: '#A1A1AA',
    fontSize: 11,
    textAlign: 'center',
  },
  footerSlow: {
    color: '#FCD34D',
    fontSize: 11,
    textAlign: 'center',
  },
  redirectContainer: {
    flex: 1,
    backgroundColor: '#09090B',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  redirectTitle: {
    color: '#F5F0E8',
    fontSize: 16,
    fontWeight: '800',
    marginTop: 14,
    textAlign: 'center',
  },
  redirectHint: {
    color: '#A1A1AA',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 18,
  },
  redirectBtn: {
    marginTop: 18,
    backgroundColor: '#F2C94C',
    borderRadius: 10,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  redirectBtnText: {
    color: '#1A1A2E',
    fontSize: 13,
    fontWeight: '800',
  },
  redirectClose: {
    marginTop: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  redirectCloseText: {
    color: '#A1A1AA',
    fontSize: 12,
    fontWeight: '600',
  },
})
