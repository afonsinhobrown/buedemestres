import { useState } from 'react'
import { ActivityIndicator, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { colors, radius } from '../lib/theme'

const OPTIONS = [
  { value: 'masculino', label: 'Masculino' },
  { value: 'feminino', label: 'Feminino' },
  { value: 'outro', label: 'Outro / prefiro não dizer' },
]

export function GenderPrompt({
  visible,
  onSelect,
}: {
  visible: boolean
  onSelect: (gender: string) => Promise<void> | void
}) {
  const [busy, setBusy] = useState<string | null>(null)

  async function choose(value: string) {
    try {
      setBusy(value)
      await onSelect(value)
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.overlay}>
        <View style={styles.card}>
          <Text style={styles.title}>Confirma o teu género</Text>
          <Text style={styles.sub}>
            Ajuda-nos a mostrar-te serviços e novidades mais relevantes para ti.
          </Text>
          {OPTIONS.map((o) => (
            <TouchableOpacity
              key={o.value}
              style={styles.btn}
              onPress={() => choose(o.value)}
              disabled={busy !== null}
              activeOpacity={0.85}
            >
              {busy === o.value ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.btnText}>{o.label}</Text>
              )}
            </TouchableOpacity>
          ))}
          <Text style={styles.note}>Podes alterar mais tarde no teu perfil.</Text>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.white,
    borderRadius: radius.xl,
    padding: 22,
  },
  title: { fontSize: 19, fontWeight: '900', color: colors.ink, marginBottom: 6 },
  sub: { fontSize: 13, color: colors.muted, lineHeight: 19, marginBottom: 16 },
  btn: {
    backgroundColor: colors.navy,
    borderRadius: radius.pill,
    paddingVertical: 13,
    alignItems: 'center',
    marginBottom: 10,
  },
  btnText: { color: colors.white, fontWeight: '900', fontSize: 14 },
  note: { fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 4 },
})
