import { useState } from 'react'
import { View, Text, StyleSheet, TextInput, ScrollView, SafeAreaView, StatusBar, TouchableOpacity } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'

import { apiFetch } from '@/lib/api'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

const TIPOS = [
  { key: 'provider_abandoned', label: '🔧 Não fez o serviço depois do diagnóstico', hint: 'O pagamento fica retido até a equipa decidir.' },
  { key: 'provider_no_show', label: '⏰ Não apareceu', hint: 'O pagamento fica retido até a equipa decidir.' },
  { key: 'off_platform_payment', label: '💸 Pediu pagamento fora da app', hint: 'Pagamentos por fora levam ao banimento. Ao denunciar, a tua conta fica protegida.' },
  { key: 'identity_mismatch', label: '🪪 Veio outra pessoa', hint: 'Quem chegou não é o mestre atribuído.' },
  { key: 'abuse', label: '⚠️ Comportamento abusivo', hint: 'Ameaças, insultos ou falta de respeito.' },
  { key: 'other', label: '📝 Outro problema', hint: '' },
] as const

export default function ReportarMestreScreen() {
  const params = useLocalSearchParams<{ jobId?: string; tipo?: string }>()
  const [tipo, setTipo] = useState<string>(
    TIPOS.some((t) => t.key === params.tipo) ? String(params.tipo) : 'provider_abandoned'
  )
  const [reason, setReason] = useState('')
  const [congelado, setCongelado] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [ticket, setTicket] = useState<string | null>(null)

  const enviar = async () => {
    if (reason.trim().length < 10) {
      Alert.alert('Descrição', 'Explica a situação com pelo menos 10 caracteres.')
      return
    }
    try {
      setSubmitting(true)
      const res = await apiFetch(`/api/reports/incident`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: params.jobId, kind: tipo, description: reason.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Não foi possível reportar.')
      setCongelado(Boolean(data.paymentFrozen))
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
              {congelado
                ? 'O teu pagamento ficou retido. A equipa de apoio vai analisar e decidir o reembolso.'
                : 'A equipa de apoio vai analisar a situação e aplicar as penalizações previstas.'}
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
      <ScreenHeader title="Reportar problema" />
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          Paga sempre pela app: o dinheiro só chega ao mestre quando confirmas o serviço. Pagamentos por fora levam ao banimento das duas contas.
        </Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>O que aconteceu?</Text>
        {TIPOS.map((t) => {
          const ativo = tipo === t.key
          return (
            <TouchableOpacity
              key={t.key}
              onPress={() => setTipo(t.key)}
              accessibilityState={{ selected: ativo }}
              style={[styles.tipo, ativo && styles.tipoAtivo]}
            >
              <Text style={[styles.tipoTexto, ativo && styles.tipoTextoAtivo]}>{t.label}</Text>
              {ativo && t.hint ? <Text style={styles.tipoHint}>{t.hint}</Text> : null}
            </TouchableOpacity>
          )
        })}
        <Text style={[styles.label, { marginTop: 12 }]}>Descreve a situação</Text>
        <TextInput
          style={styles.textarea}
          multiline
          numberOfLines={5}
          value={reason}
          onChangeText={setReason}
          placeholder="O que aconteceu, a que horas, o que o mestre disse..."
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
  tipo: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    marginTop: 8,
  },
  tipoAtivo: { borderColor: colors.navy, backgroundColor: colors.paper },
  tipoTexto: { color: colors.navy, fontSize: 13, fontWeight: '700' },
  tipoTextoAtivo: { fontWeight: '900' },
  tipoHint: { color: colors.muted, fontSize: 11, marginTop: 4, lineHeight: 15 },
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
