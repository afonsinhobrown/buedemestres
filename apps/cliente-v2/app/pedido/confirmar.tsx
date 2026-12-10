import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator, ScrollView, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

import { apiFetch } from '@/lib/api'
import { Button, ScreenHeader, StatusScreen } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

export default function ConfirmarServicoScreen() {
  const params = useLocalSearchParams<{ jobId: string }>()
  const [confirmado, setConfirmado] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [jobStatus, setJobStatus] = useState<string | null>(null)

  useEffect(() => {
    if (!params.jobId) return

    let timer: NodeJS.Timeout

    const carregarEstado = async () => {
      const { data } = await supabase
        .from('jobs')
        .select('status')
        .or(`id.eq.${params.jobId},request_id.eq.${params.jobId}`)
        .maybeSingle()

      if (data?.status) setJobStatus(data.status)
    }

    carregarEstado()
    timer = setInterval(carregarEstado, 2500)

    return () => clearInterval(timer)
  }, [params.jobId])

  const handleConfirmar = async () => {
    Alert.alert(
      'Confirmar conclusão',
      'O serviço foi realizado a contento? O valor retido será libertado ao mestre.',
      [
        {
          text: 'Não, tenho um problema',
          style: 'destructive',
          onPress: () => router.push({ pathname: '/pedido/disputa', params: { jobId: params.jobId } })
        },
        {
          text: 'Sim, serviço concluído',
          onPress: async () => {
            try {
              setIsSubmitting(true)
              const res = await apiFetch(`/api/payments/release`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jobId: params.jobId })
              })
              const data = await res.json().catch(() => ({}))
              if (!res.ok || !data?.ok) {
                throw new Error(data?.error || 'Não foi possível libertar o pagamento.')
              }
              setConfirmado(true)
            } catch (err: any) {
              Alert.alert('Erro', err.message || 'Falha ao confirmar a conclusão.')
            } finally {
              setIsSubmitting(false)
            }
          }
        }
      ]
    )
  }

  if (confirmado || jobStatus === 'completed') {
    return (
      <StatusScreen
        icon="🏆"
        title="Serviço concluído!"
        text="O pagamento foi libertado ao mestre. Obrigado por usares o Bué de Mestres!"
      >
        <Button label="⭐ Avaliar o mestre" onPress={() => router.push({ pathname: '/avaliar', params: { jobId: params.jobId } })} />
        <Button label="Voltar ao início" variant="ghost" onPress={() => router.replace('/')} />
      </StatusScreen>
    )
  }

  const aguardandoMestre = jobStatus !== 'awaiting_confirmation'

  if (jobStatus === 'disputed') {
    return (
      <StatusScreen
        icon="🛡️"
        tone="blue"
        title="Disputa em análise"
        text="O pagamento continua retido enquanto a equipa de apoio analisa o caso. Vais receber novidades pelo sistema."
      >
        <Button label="Ver os meus pedidos" onPress={() => router.replace('/pedidos')} />
        <Button label="Voltar ao início" variant="ghost" onPress={() => router.replace('/')} />
      </StatusScreen>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.scrollContent}>
      <ScreenHeader
        title="Serviço em curso"
        subtitle={
          aguardandoMestre
            ? 'Aguarda que o mestre marque o serviço como terminado'
            : 'Confirma quando o trabalho estiver terminado'
        }
      />

      <View style={styles.infoCard}>
        <Text style={styles.infoIcon}>{aguardandoMestre ? '⏳' : '🔒'}</Text>
        <View style={styles.infoText}>
          <Text style={styles.infoTitle}>
            {aguardandoMestre ? 'O mestre ainda está a trabalhar' : 'Pagamento retido'}
          </Text>
          <Text style={styles.infoDesc}>
            {aguardandoMestre
              ? 'Assim que o mestre concluir o serviço no sistema, esta tela actualiza sozinha e poderás verificar o trabalho.'
              : 'O valor está guardado e será libertado ao mestre assim que confirmares. Tens 24 horas para confirmar ou reportar um problema — depois disso, o pagamento é libertado automaticamente.'}
          </Text>
        </View>
      </View>

      {aguardandoMestre ? (
        <View style={styles.waitingBox}>
          <ActivityIndicator color={colors.blue} />
          <Text style={styles.waitingText}>À espera da confirmação do mestre...</Text>
        </View>
      ) : (
        <TouchableOpacity
          style={[styles.btnConcluir, isSubmitting && { opacity: 0.6 }]}
          onPress={handleConfirmar}
          disabled={isSubmitting}
          activeOpacity={0.85}
        >
          <Text style={styles.btnConcluirText}>
            {isSubmitting ? 'A libertar pagamento...' : '✓ Serviço concluído'}
          </Text>
        </TouchableOpacity>
      )}

      <TouchableOpacity
        style={styles.btnProblema}
        onPress={() => router.push({ pathname: '/pedido/disputa', params: { jobId: params.jobId } })}
      >
        <Text style={styles.btnProblemaText}>⚠ Tive um problema</Text>
      </TouchableOpacity>
    </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  scrollContent: { flexGrow: 1, padding: 18, paddingBottom: 32 },
  infoCard: {
    flexDirection: 'row',
    gap: 14,
    padding: 16,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 18,
    alignItems: 'flex-start',
    ...shadows.card,
  },
  infoIcon: {
    fontSize: 22,
    width: 44,
    height: 44,
    lineHeight: 44,
    textAlign: 'center',
    borderRadius: 14,
    backgroundColor: colors.soft,
    overflow: 'hidden',
  },
  infoText: { flex: 1 },
  infoTitle: { fontWeight: '900', color: colors.ink, fontSize: 15, marginBottom: 4 },
  infoDesc: { fontSize: 12, color: colors.muted, lineHeight: 18 },
  waitingBox: {
    paddingVertical: 18,
    alignItems: 'center',
    gap: 10,
    marginBottom: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  waitingText: { color: colors.muted, fontWeight: '700', fontSize: 13 },
  btnConcluir: {
    minHeight: 54,
    borderRadius: radius.md,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  btnConcluirText: { color: colors.white, fontWeight: '900', fontSize: 15 },
  btnProblema: {
    minHeight: 50,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.redSoft,
  },
  btnProblemaText: { color: colors.red, fontWeight: '900', fontSize: 14 },
})
