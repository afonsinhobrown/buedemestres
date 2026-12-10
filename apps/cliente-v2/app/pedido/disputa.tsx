import { View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'
import { useState } from 'react'

import { apiFetch } from '@/lib/api'
import { Button, ScreenHeader, StatusScreen } from '@/components/v2'
import { colors, radius } from '@/lib/theme'

const MOTIVOS = [
  'O trabalho não ficou como combinado',
  'O mestre não concluiu o serviço',
  'Danos causados durante o serviço',
  'Cobrança diferente do valor acordado',
  'Outro problema'
]

export default function DisputaScreen() {
  const params = useLocalSearchParams<{ jobId: string }>()
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [detalhes, setDetalhes] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [ticket, setTicket] = useState<string | null>(null)

  const handleSubmeter = async () => {
    if (!params.jobId) {
      Alert.alert('Erro', 'Trabalho não identificado.')
      return
    }
    if (detalhes.trim().length < 10) {
      Alert.alert('Detalhes em falta', 'Descreve o problema com pelo menos 10 caracteres.')
      return
    }

    try {
      setIsSubmitting(true)
      const res = await apiFetch(`/api/payments/dispute`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jobId: params.jobId,
          reason: `${motivo}. ${detalhes.trim()}`
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Não foi possível abrir a disputa.')
      }
      setTicket(data.ticket ? String(data.ticket) : 'registada')
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Falha ao abrir a disputa.')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (ticket) {
    return (
      <StatusScreen
        icon="🛡️"
        tone="blue"
        title="Disputa registada"
        text="O pagamento ficou retido enquanto a equipa de apoio analisa o caso. Vais receber novidades pelo sistema."
      >
        <View style={styles.ticketBox}>
          <Text style={styles.ticketLabel}>REFERÊNCIA DO TICKET</Text>
          <Text style={styles.ticketValue}>#{ticket}</Text>
        </View>
        <Button label="Ver os meus pedidos" onPress={() => router.replace('/pedidos')} />
        <Button label="Voltar ao início" variant="ghost" onPress={() => router.replace('/')} />
      </StatusScreen>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <ScreenHeader title="Tive um problema" />
      <View style={styles.notice}>
        <Text style={styles.noticeText}>
          🔒 O valor continua retido até a situação ser resolvida pela equipa de apoio.
        </Text>
      </View>

      <Text style={styles.label}>O que aconteceu?</Text>
      {MOTIVOS.map((m) => (
        <TouchableOpacity
          key={m}
          style={[styles.motivoItem, motivo === m && styles.motivoItemActive]}
          onPress={() => setMotivo(m)}
          activeOpacity={0.7}
        >
          <View style={[styles.radio, motivo === m && styles.radioActive]}>
            {motivo === m && <View style={styles.radioDot} />}
          </View>
          <Text style={[styles.motivoText, motivo === m && styles.motivoTextActive]}>{m}</Text>
        </TouchableOpacity>
      ))}

      <Text style={[styles.label, { marginTop: 18 }]}>Descreve os detalhes</Text>
      <TextInput
        style={styles.textarea}
        multiline
        numberOfLines={5}
        placeholder="Explica o que correu mal para a equipa poder mediar..."
        placeholderTextColor={colors.muted}
        value={detalhes}
        onChangeText={setDetalhes}
        maxLength={1000}
      />

      <TouchableOpacity
        style={[styles.btnDanger, isSubmitting && { opacity: 0.6 }]}
        onPress={handleSubmeter}
        disabled={isSubmitting}
        activeOpacity={0.85}
      >
        <Text style={styles.btnDangerText}>
          {isSubmitting ? 'A abrir disputa…' : 'Abrir disputa e reter pagamento'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.btnSkip} onPress={() => router.back()}>
        <Text style={styles.btnSkipText}>Cancelar</Text>
      </TouchableOpacity>
    </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 18, paddingBottom: 32 },
  notice: { padding: 14, borderRadius: radius.lg, backgroundColor: colors.soft, marginBottom: 16 },
  noticeText: { color: colors.blue, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  label: { fontSize: 13, fontWeight: '900', color: colors.ink, marginBottom: 8 },
  motivoItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: radius.md,
    marginBottom: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  motivoItemActive: { backgroundColor: colors.redSoft, borderColor: colors.red },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.line,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  radioActive: { borderColor: colors.red },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.red },
  motivoText: { fontSize: 13, color: colors.ink, fontWeight: '700', flex: 1 },
  motivoTextActive: { color: colors.red, fontWeight: '900' },
  textarea: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    fontSize: 14,
    color: colors.ink,
    minHeight: 120,
    textAlignVertical: 'top',
  },
  btnDanger: {
    marginTop: 20,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDangerText: { color: colors.white, fontWeight: '900', fontSize: 14 },
  btnSkip: { paddingVertical: 14, alignItems: 'center' },
  btnSkipText: { color: colors.muted, fontWeight: '700', fontSize: 13 },
  ticketBox: {
    alignItems: 'center',
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.paper,
  },
  ticketLabel: { color: colors.muted, fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  ticketValue: { color: colors.ink, fontSize: 26, fontWeight: '900', marginTop: 4 },
})
