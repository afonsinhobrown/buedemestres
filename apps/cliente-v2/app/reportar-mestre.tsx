import { useState } from 'react'
import { View, Text, StyleSheet, TextInput, ScrollView, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'

import { apiFetch } from '@/lib/api'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

export default function ReportarMestreScreen() {
  const params = useLocalSearchParams<{ jobId?: string }>()
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [ticket, setTicket] = useState<string | null>(null)

  const enviar = async () => {
    if (reason.trim().length < 10) {
      Alert.alert('Descrição', 'Explica a situação com pelo menos 10 caracteres.')
      return
    }
    try {
      setSubmitting(true)
      const res = await apiFetch(`/api/reports/provider`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: params.jobId, reason: reason.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Não foi possível reportar.')
      setTicket(data.ticket ? String(data.ticket) : 'registado')
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Falha ao reportar.')
    } finally {
      setSubmitting(false)
    }
  }

  if (ticket) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.success}>
          <View style={styles.successCard}>
            <View style={styles.successIcon}>
              <Text style={{ fontSize: 30 }}>🛡️</Text>
            </View>
            <Text style={styles.successTitle}>Reporte registado</Text>
            <Text style={styles.successText}>
              A equipa de apoio vai analisar a situação e aplicar as penalizações previstas.
            </Text>
            <View style={styles.ticketPill}>
              <Text style={styles.ticketText}>Ticket #{ticket}</Text>
            </View>
            <Button label="Voltar ao início" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch', marginTop: 18 }} />
          </View>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Reportar mestre" />
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          Se quem chegou ao local não é o mestre atribuído, reporta. A substituição não autorizada é punível.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>O que aconteceu?</Text>
        <TextInput
          style={styles.textarea}
          multiline
          numberOfLines={5}
          value={reason}
          onChangeText={setReason}
          placeholder="Descreve o mestre que apareceu, horário e qualquer detalhe relevante..."
          placeholderTextColor={colors.muted}
        />
        <Button
          label={submitting ? 'A enviar…' : 'Enviar reporte'}
          onPress={enviar}
          disabled={submitting}
          style={{ marginTop: 14 }}
        />
      </View>
    </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  scrollContent: { flexGrow: 1, padding: 18, paddingBottom: 32 },
  notice: {
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.redSoft,
    marginBottom: 14,
  },
  noticeText: { color: colors.red, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  card: {
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  label: { color: colors.ink, fontSize: 13, fontWeight: '900', marginBottom: 8 },
  textarea: {
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    fontSize: 14,
    color: colors.ink,
    minHeight: 120,
    textAlignVertical: 'top',
  },
  success: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
  successCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    padding: 24,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  successIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.greenSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  successTitle: { color: colors.ink, fontSize: 20, fontWeight: '900', marginBottom: 6 },
  successText: { color: colors.muted, fontSize: 13, textAlign: 'center', lineHeight: 19 },
  ticketPill: {
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.soft,
  },
  ticketText: { color: colors.blue, fontSize: 13, fontWeight: '900' },
})
