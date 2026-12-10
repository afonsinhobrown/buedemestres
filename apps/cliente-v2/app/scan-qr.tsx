import { useRef, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, ScrollView, SafeAreaView } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'
import { CameraView, useCameraPermissions } from 'expo-camera'
import { useAuthStore } from '@/lib/useAuthStore'

import { apiFetch } from '@/lib/api'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

export default function ScanQrScreen() {
  const params = useLocalSearchParams<{ jobId?: string; phase?: string }>()
  const phase = params.phase === 'finish' ? 'finish' : 'start'
  const user = useAuthStore((s) => s.user)
  const profile = useAuthStore((s) => s.profile)
  const userId = user?.id || profile?.id || ''
  const [permission, requestPermission] = useCameraPermissions()
  const [processing, setProcessing] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const lockRef = useRef(false)

  const validar = async (payload: { token?: string; code?: string }) => {
    if (lockRef.current || !userId) return
    lockRef.current = true
    try {
      setProcessing(true)
      const res = await apiFetch(`/api/jobs/qr/validate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          jobId: params.jobId,
          phase,
          clientId: userId,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'QR inválido.')

      Alert.alert(
        phase === 'start' ? 'Serviço iniciado' : 'Serviço finalizado',
        phase === 'start'
          ? 'Identidade confirmada e serviço iniciado.'
          : 'Conclusão confirmada. Agora podes libertar o pagamento.',
        [{ text: 'OK', onPress: () => router.replace({ pathname: '/pedido/mestre-a-caminho', params: { jobId: params.jobId } }) }]
      )
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Não foi possível validar o QR.')
      lockRef.current = false
    } finally {
      setProcessing(false)
    }
  }

  if (!permission) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.blue} />
      </View>
    )
  }

  if (!permission.granted) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <ScrollView contentContainerStyle={styles.permContent} keyboardShouldPersistTaps="handled">
          <ScreenHeader title={phase === 'start' ? 'QR de início' : 'QR de conclusão'} />
          <View style={styles.permCard}>
            <View style={styles.permIcon}>
              <Text style={{ fontSize: 28 }}>📷</Text>
            </View>
            <Text style={styles.permissionText}>Precisamos da câmara para ler o QR do mestre.</Text>
            <Button label="Permitir câmara" onPress={requestPermission} style={{ alignSelf: 'stretch' }} />
          </View>
          <View style={[styles.permCard, { marginTop: 12 }]}>
            <Text style={styles.manualTitle}>Ou introduz o código manual</Text>
            <TextInput
              style={styles.manualInput}
              value={manualCode}
              onChangeText={setManualCode}
              placeholder="Código de 6 dígitos"
              placeholderTextColor={colors.muted}
              autoCapitalize="characters"
              maxLength={6}
            />
            <Button label="Validar código" variant="dark" onPress={() => validar({ code: manualCode })} style={{ alignSelf: 'stretch' }} />
          </View>
        </ScrollView>
      </SafeAreaView>
    )
  }

  const AnyCameraView = CameraView as any

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent}>
      <AnyCameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }: any) => {
          if (!processing) validar({ token: data })
        }}
      />
      <View style={styles.overlay}>
        <Text style={styles.title}>
          {phase === 'start' ? 'Ler QR de início' : 'Ler QR de conclusão'}
        </Text>
        <Text style={styles.sub}>Aponta para o QR no telemóvel do mestre.</Text>
        <View style={styles.frame} />
        {processing && <ActivityIndicator color={colors.yellow} style={{ marginTop: 16 }} />}
        <View style={styles.manualBox}>
          <Text style={styles.manualTitle}>Código manual</Text>
          <TextInput
            style={styles.manualInput}
            value={manualCode}
            onChangeText={setManualCode}
            placeholder="XXXXXX"
            placeholderTextColor={colors.muted}
            autoCapitalize="characters"
            maxLength={6}
          />
          <Button label="Validar código" onPress={() => validar({ code: manualCode })} style={{ alignSelf: 'stretch' }} />
        </View>
        <TouchableOpacity style={styles.cancelBtn} onPress={() => router.back()}>
          <Text style={styles.cancelText}>Cancelar</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  container: { flex: 1, backgroundColor: '#000' },
  scrollContent: { flexGrow: 1, minHeight: '100%' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: colors.paper },
  permContent: { padding: 18, paddingBottom: 32 },
  permCard: {
    alignItems: 'center',
    padding: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  permIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  overlay: {
    flexGrow: 1,
    backgroundColor: 'rgba(11,18,32,0.45)',
    alignItems: 'center',
    paddingTop: 60,
    paddingBottom: 32,
    paddingHorizontal: 20,
  },
  title: { color: colors.white, fontSize: 22, fontWeight: '900' },
  sub: { color: 'rgba(255,255,255,0.8)', fontSize: 13, marginTop: 4, textAlign: 'center' },
  frame: { width: 240, height: 240, borderWidth: 3, borderColor: colors.yellow, borderRadius: radius.xl, marginTop: 24 },
  manualBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 16,
    marginTop: 20,
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
  },
  manualTitle: { color: colors.ink, fontWeight: '900', fontSize: 12, marginBottom: 8 },
  manualInput: {
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    width: '100%',
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '900',
    color: colors.ink,
    paddingVertical: 10,
    marginBottom: 10,
    letterSpacing: 4,
  },
  cancelBtn: { marginTop: 16, padding: 10 },
  cancelText: { color: colors.white, fontWeight: '800' },
  permissionText: { color: colors.ink, fontSize: 14, textAlign: 'center', marginBottom: 14, lineHeight: 20 },
})
