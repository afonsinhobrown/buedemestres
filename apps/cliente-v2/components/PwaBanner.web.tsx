import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
// Caminho explícito: estas funções só existem na versão web.
import { enableWebPush, getWebPushState } from '../lib/push.web'
import { colors, radius, spacing } from '../lib/theme'

const DISMISS_DAYS = 7

function isIOS() {
  return (
    /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  )
}

function isInstalled() {
  return (
    (navigator as any).standalone === true ||
    window.matchMedia('(display-mode: standalone)').matches
  )
}

/** Browsers dentro de outras apps não têm «Adicionar ao ecrã principal». */
function isInAppBrowser() {
  return /FBAN|FBAV|Instagram|TikTok|musical_ly|Line\//i.test(navigator.userAgent)
}

function dismissed(key: string) {
  try {
    return Date.now() - Number(localStorage.getItem(key) || 0) < DISMISS_DAYS * 86400000
  } catch {
    return false
  }
}

function pickMode(signedIn: boolean): 'install' | 'push' | null {
  if (typeof window === 'undefined') return null
  if (isIOS() && !isInstalled()) return 'install'
  if (signedIn && isInstalled() && getWebPushState() === 'prompt') return 'push'
  return null
}

export function PwaBanner({ signedIn }: { signedIn: boolean }) {
  const [, refresh] = useState(0)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const mode = pickMode(signedIn)
  const key = `bdm-pwa-${mode}`
  if (!error && (!mode || dismissed(key))) return null

  function dismiss() {
    try {
      localStorage.setItem(key, String(Date.now()))
    } catch {}
    setError('')
    refresh((n) => n + 1)
  }

  async function activate() {
    setBusy(true)
    setError('')
    try {
      await enableWebPush()
    } catch (e: any) {
      setError(e?.message || 'Não foi possível ativar as notificações.')
    } finally {
      setBusy(false)
    }
  }

  const install = mode === 'install'
  const steps = isInAppBrowser()
    ? ['Abre este endereço no Safari.', 'Toca em Partilhar.', 'Escolhe «Adicionar ao ecrã principal».']
    : [
        'Toca em Partilhar (o quadrado com a seta para cima).',
        'Escolhe «Adicionar ao ecrã principal» e confirma.',
        'Abre a app pelo novo ícone, entra e ativa as notificações.',
      ]

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.title}>
          {install ? 'Instala a app no teu iPhone' : 'Recebe avisos no telemóvel'}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={install ? () => setOpen(!open) : activate}
          style={styles.action}
        >
          <Text style={styles.actionText}>
            {install ? (open ? 'Fechar' : 'Ver como') : busy ? 'A ativar...' : 'Ativar'}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Agora não"
          hitSlop={10}
          onPress={dismiss}
          style={styles.close}
        >
          <Text style={styles.closeText}>×</Text>
        </Pressable>
      </View>
      {install && open
        ? steps.map((step, index) => (
            <Text key={step} style={styles.step}>
              {index + 1}. {step}
            </Text>
          ))
        : null}
      {error ? <Text style={styles.step}>{error}</Text> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.navy, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { flex: 1, color: colors.white, fontSize: 14, fontWeight: '700' },
  action: {
    backgroundColor: colors.yellow,
    borderRadius: radius.sm,
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  actionText: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  close: { minWidth: 32, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.white, fontSize: 24, lineHeight: 26 },
  step: { color: colors.white, fontSize: 14, lineHeight: 20, marginTop: spacing.sm },
})
