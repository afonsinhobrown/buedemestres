import { useEffect, useState } from 'react'
import { View, Text, ActivityIndicator, StyleSheet, SafeAreaView, StatusBar, TouchableOpacity } from 'react-native'
import { useLocalSearchParams, router } from 'expo-router'
import { supabase } from '@/lib/supabase'
import { colors, radius } from '@/lib/theme'

export default function AuthCallbackScreen() {
  const { code, sb_flow_id } = useLocalSearchParams<{ code?: string; sb_flow_id?: string }>()
  const [erro, setErro] = useState<string | null>(null)

  useEffect(() => {
    if (!code) {
      setErro('Link de confirmação inválido ou já utilizado.')
      return
    }
    supabase.auth
      .exchangeCodeForSession(code, sb_flow_id ? { flowId: sb_flow_id } : undefined)
      .then(({ error }) => {
        if (error) {
          setErro('O teu email foi confirmado. Volta a entrar com o teu email e senha.')
        } else {
          router.replace('/')
        }
      })
      .catch(() => setErro('O teu email foi confirmado. Volta a entrar com o teu email e senha.'))
  }, [code, sb_flow_id])

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <View style={styles.container}>
        {erro ? (
          <>
            <Text style={styles.erroTitulo}>Confirmação</Text>
            <Text style={styles.erroTexto}>{erro}</Text>
            <TouchableOpacity style={styles.btn} onPress={() => router.replace('/entrar')}>
              <Text style={styles.btnText}>Ir para o login</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <ActivityIndicator size="large" color={colors.blue} />
            <Text style={styles.texto}>A confirmar o seu email…</Text>
          </>
        )}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  texto: { marginTop: 16, color: colors.ink, fontSize: 15, fontWeight: '700' },
  erroTitulo: { color: colors.ink, fontSize: 20, fontWeight: '900', marginBottom: 8 },
  erroTexto: { color: colors.muted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  btn: {
    minHeight: 48,
    justifyContent: 'center',
    backgroundColor: colors.yellow,
    borderRadius: radius.md,
    paddingHorizontal: 32,
    marginTop: 24,
  },
  btnText: { color: colors.navy, fontWeight: '900', fontSize: 14 },
})
