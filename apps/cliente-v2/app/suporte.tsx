import { View, Text, StyleSheet, TouchableOpacity, ScrollView, SafeAreaView, StatusBar, TextInput } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { router, useLocalSearchParams } from 'expo-router'
import { useState, useEffect } from 'react'
import { supabase } from '@/lib/supabase'
import { validateAntiPhoneBypass } from '@/lib/antiPhoneBypass'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

const MOTIVOS = [
  { id: 'atraso_mestre', label: '🚗 Mestre atrasado ou não compareceu' },
  { id: 'disputa_valor', label: '💰 Disputa de valor ou retenção de pagamento (Escrow)' },
  { id: 'trabalho_incompleto', label: '⚠️ Trabalho não realizado ou incompleto' },
  { id: 'duvida_geral', label: '❓ Dúvida geral ou falar com operador' }
]

export default function SuporteScreen() {
  const params = useLocalSearchParams<{ jobId?: string; assunto?: string; descricao?: string }>()

  const [motivo, setMotivo] = useState(params.jobId ? 'disputa_valor' : 'atraso_mestre')
  const [descricao, setDescricao] = useState(params.descricao || '')
  const [bypassError, setBypassError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [ticketCriado, setTicketCriado] = useState<string | null>(null)

  const handleDescricaoChange = (text: string) => {
    setDescricao(text)
    const validation = validateAntiPhoneBypass(text)
    if (!validation.isValid) {
      setBypassError(validation.errorMessage || 'Não é permitido partilhar contactos.')
    } else {
      setBypassError(null)
    }
  }

  const handleEnviarTicket = async () => {
    if (!descricao.trim()) {
      Alert.alert('Campo Obrigatório', 'Por favor descreva o problema ou dúvida.')
      return
    }

    if (bypassError) {
      Alert.alert('Aviso de Segurança', bypassError)
      return
    }

    try {
      setIsSubmitting(true)
      const ticketSubject = MOTIVOS.find(m => m.id === motivo)?.label || 'Apoio ao Cliente'
      const slug =
        motivo === 'disputa_valor'
          ? 'pagamento'
          : motivo === 'duvida_geral'
          ? 'conta'
          : 'disputa'

      const { data: category } = await supabase
        .from('ticket_categories')
        .select('id')
        .eq('slug', slug)
        .maybeSingle()

      if (!category?.id) {
        throw new Error('Categoria de suporte indisponível.')
      }

      const { data: number, error } = await supabase.rpc('create_ticket', {
        p_category: category.id,
        p_subject: ticketSubject,
        p_description: descricao.trim(),
        p_job: params.jobId || null,
      })

      if (error) throw error

      setTicketCriado(number ? String(number) : 'registado')
    } catch (err: any) {
      console.error('Erro ao submeter ticket:', err)
      Alert.alert('Erro', err.message || 'Ocorreu um erro ao submeter o pedido de apoio.')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <ScreenHeader title="Suporte" subtitle="Estamos aqui para te proteger e mediar qualquer situação" />
        {ticketCriado ? (
          <View style={styles.successCard}>
            <View style={styles.successIcon}>
              <Text style={{ fontSize: 30 }}>✅</Text>
            </View>
            <Text style={styles.successTitle}>Ticket criado</Text>
            <View style={styles.ticketPill}>
              <Text style={styles.ticketRefText}>Referência #{ticketCriado}</Text>
            </View>
            <Text style={styles.successDesc}>
              A equipa de moderação da Bué de Mestres já recebeu o seu relatório e entrará em contacto pelo sistema.
            </Text>

            <Button
              label="Abrir conversa com o apoio"
              onPress={() => router.push({ pathname: '/suporte-chat', params: { numero: ticketCriado } })}
              style={{ alignSelf: 'stretch' }}
            />
            <Button
              label="Ver os meus pedidos"
              variant="ghost"
              onPress={() => router.push('/pedidos')}
              style={{ alignSelf: 'stretch', marginTop: 10 }}
            />
          </View>
        ) : (
          <>
            {/* Contactos Rápidos Oficiais */}
            <View style={styles.contactCard}>
              <Text style={styles.contactEyebrow}>LINHA DE APOIO</Text>
              <Text style={styles.contactCardTitle}>Canais directos oficiais</Text>
              <Text style={styles.contactCardDesc}>
                Para situações urgentes ou mediação imediata com o operador da plataforma:
              </Text>
              
              <TouchableOpacity 
                style={styles.whatsappBtn}
                onPress={() => Alert.alert('Apoio WhatsApp', 'Números: 877981166, 847981166. Email: tecnoincubadora.info@tecnoincubadora.org')}
                activeOpacity={0.8}
              >
                <Text style={styles.whatsappBtnText}>💬 WhatsApp oficial Bué de Mestres</Text>
              </TouchableOpacity>

              <TouchableOpacity 
                style={styles.reboqueBtn}
                onPress={() => router.push('/pedido/novo?categoria=mecanico')}
                activeOpacity={0.8}
              >
                <Text style={styles.reboqueBtnText}>🚨 Pedir reboque ou mestre urgente</Text>
              </TouchableOpacity>
            </View>

            {/* Formulário de Ticket */}
            <View style={styles.formCard}>
              <TouchableOpacity
                style={styles.botBtn}
                onPress={() => router.push('/ajuda-bot')}
                activeOpacity={0.8}
              >
                <Text style={styles.botBtnText}>🤖 Resolver primeiro com o assistente</Text>
              </TouchableOpacity>
              <Text style={styles.formTitle}>Abrir chamado</Text>
              
              {params.jobId && (
                <View style={styles.jobRefBox}>
                  <Text style={styles.jobRefLabel}>Pedido referenciado</Text>
                  <Text style={styles.jobRefValue}>ID: {params.jobId.substring(0, 12)}... {params.assunto ? `(${params.assunto})` : ''}</Text>
                </View>
              )}

              <Text style={styles.label}>Qual é a situação?</Text>
              {MOTIVOS.map(m => (
                <TouchableOpacity 
                  key={m.id}
                  style={[styles.motivoItem, motivo === m.id && styles.motivoItemActive]}
                  onPress={() => setMotivo(m.id)}
                  activeOpacity={0.7}
                >
                  <View style={[styles.radioCircle, motivo === m.id && styles.radioCircleActive]}>
                    {motivo === m.id && <View style={styles.radioDot} />}
                  </View>
                  <Text style={[styles.motivoText, motivo === m.id && styles.motivoTextActive]}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}

              <Text style={[styles.label, { marginTop: 18 }]}>Descreva o que aconteceu</Text>
              <TextInput 
                style={[styles.textarea, bypassError && styles.textareaError]}
                multiline
                numberOfLines={4}
                placeholder="Explique os detalhes para a nossa equipa ajudar da melhor forma..."
                placeholderTextColor={colors.muted}
                value={descricao}
                onChangeText={handleDescricaoChange}
              />

              {bypassError && (
                <Text style={styles.bypassErrorText}>⚠️ {bypassError}</Text>
              )}

              <Button
                label={isSubmitting ? 'A enviar…' : 'Enviar chamado'}
                disabled={isSubmitting || !!bypassError}
                onPress={handleEnviarTicket}
                style={{ marginTop: 18 }}
              />
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 18, paddingBottom: 32 },

  contactCard: {
    padding: 18,
    marginBottom: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.navy,
  },
  contactEyebrow: { color: '#9DB4D4', fontSize: 9, fontWeight: '900', letterSpacing: 1 },
  contactCardTitle: { color: colors.white, fontSize: 17, fontWeight: '900', marginTop: 3, marginBottom: 4 },
  contactCardDesc: { color: 'rgba(255,255,255,0.75)', fontSize: 12, lineHeight: 17, marginBottom: 14 },
  whatsappBtn: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: '#22C55E',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  whatsappBtnText: { color: colors.white, fontWeight: '900', fontSize: 14 },
  reboqueBtn: {
    minHeight: 46,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  reboqueBtnText: { color: colors.white, fontWeight: '800', fontSize: 13 },

  formCard: {
    padding: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  formTitle: { fontSize: 17, fontWeight: '900', color: colors.ink, marginBottom: 12 },
  botBtn: {
    minHeight: 46,
    borderRadius: radius.md,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  botBtnText: { color: colors.blue, fontWeight: '900', fontSize: 13 },
  jobRefBox: {
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.paper,
    marginBottom: 14,
  },
  jobRefLabel: { fontSize: 10, color: colors.muted, fontWeight: '800' },
  jobRefValue: { fontSize: 13, color: colors.ink, fontWeight: '800', marginTop: 2 },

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
  motivoItemActive: { backgroundColor: '#F8FAFF', borderColor: colors.blue },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.line,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  radioCircleActive: { borderColor: colors.blue },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.blue },
  motivoText: { fontSize: 13, color: colors.ink, fontWeight: '700', flex: 1 },
  motivoTextActive: { color: colors.blue, fontWeight: '900' },

  textarea: {
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 12,
    fontSize: 14,
    color: colors.ink,
    minHeight: 100,
    textAlignVertical: 'top',
  },
  textareaError: { borderColor: colors.red, backgroundColor: colors.redSoft },
  bypassErrorText: { color: colors.red, fontSize: 12, marginTop: 6, fontWeight: '700' },

  successCard: {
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
  successTitle: { fontSize: 20, fontWeight: '900', color: colors.ink, marginBottom: 8 },
  ticketPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.soft,
    marginBottom: 12,
  },
  ticketRefText: { fontSize: 13, fontWeight: '900', color: colors.blue },
  successDesc: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19, marginBottom: 18 },
})
