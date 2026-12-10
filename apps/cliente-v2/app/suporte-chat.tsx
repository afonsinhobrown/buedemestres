import { useEffect, useRef, useState } from 'react'
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator, Linking, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/useAuthStore'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius } from '@/lib/theme'

type TicketMessage = { id: string; author_id: string; body: string; created_at: string; is_internal: boolean }

export default function SuporteChatScreen() {
  const params = useLocalSearchParams<{ numero?: string }>()
  const numero = params.numero || ''
  const user = useAuthStore((s) => s.user)
  const profile = useAuthStore((s) => s.profile)
  const userId = user?.id || profile?.id || ''
  const [loading, setLoading] = useState(true)
  const [ticket, setTicket] = useState<any>(null)
  const [messages, setMessages] = useState<TicketMessage[]>([])
  const [texto, setTexto] = useState('')
  const [sending, setSending] = useState(false)
  const scrollRef = useRef<ScrollView>(null)

  useEffect(() => {
    if (!numero || !userId) {
      setLoading(false)
      return
    }
    let channel: ReturnType<typeof supabase.channel> | null = null

    const carregar = async () => {
      const { data: ticketData } = await supabase
        .from('tickets')
        .select('id, number, subject, status, requester_id')
        .eq('number', numero)
        .maybeSingle()

      if (!ticketData || ticketData.requester_id !== userId) {
        setLoading(false)
        return
      }
      setTicket(ticketData)

      const { data: msgs } = await supabase
        .from('ticket_messages')
        .select('id, author_id, body, created_at, is_internal')
        .eq('ticket_id', ticketData.id)
        .eq('is_internal', false)
        .order('created_at', { ascending: true })
      setMessages((msgs as TicketMessage[]) || [])
      setLoading(false)

      channel = supabase
        .channel(`ticket_${ticketData.id}_${Date.now()}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'ticket_messages', filter: `ticket_id=eq.${ticketData.id}` },
          (payload) => {
            const row = payload.new as TicketMessage
            if (!row.is_internal) setMessages((prev) => [...prev, row])
          }
        )
        .subscribe()
    }
    carregar()

    return () => {
      if (channel) supabase.removeChannel(channel)
    }
  }, [numero, userId])

  const enviar = async () => {
    const body = texto.trim()
    if (!body || !ticket || !userId) return
    try {
      setSending(true)
      setTexto('')
      const { error } = await supabase.from('ticket_messages').insert({
        ticket_id: ticket.id,
        author_id: userId,
        body,
      })
      if (error) throw error
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50)
    } catch (err: any) {
      setTexto(body)
      Alert.alert('Erro', err.message || 'Não foi possível enviar.')
    } finally {
      setSending(false)
    }
  }

  if (!loading && !ticket) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>Ticket não encontrado.</Text>
        <Button label="Voltar" variant="ghost" onPress={() => router.back()} style={{ marginTop: 14, minWidth: 160 }} />
      </View>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.surface} />
    <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.headerWrap}>
        <ScreenHeader
          title={ticket ? `TKT-${ticket.number}` : 'Suporte'}
          subtitle={ticket?.subject || 'Conversa com o centro de ajuda'}
          right={
            <TouchableOpacity style={styles.callBtn} onPress={() => Linking.openURL('tel:877981166')} accessibilityLabel="Pedir chamada">
              <Text style={styles.callBtnText}>📞 Ligar</Text>
            </TouchableOpacity>
          }
        />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.blue} />
        </View>
      ) : (
        <ScrollView ref={scrollRef} style={styles.messages} contentContainerStyle={styles.messagesContent} onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}>
          {messages.length === 0 ? (
            <Text style={styles.empty}>Ainda não há mensagens neste ticket.</Text>
          ) : (
            messages.map((message) => {
              const mine = message.author_id === userId
              return (
                <View key={message.id} style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
                  <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{message.body}</Text>
                  <Text style={[styles.bubbleTime, mine && styles.bubbleTimeMine]}>
                    {new Date(message.created_at).toLocaleTimeString('pt-MZ', { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                </View>
              )
            })
          )}
        </ScrollView>
      )}

      <View style={styles.inputRow}>
        <TextInput style={styles.input} placeholder="Escreve para o apoio..." placeholderTextColor={colors.muted} value={texto} onChangeText={setTexto} multiline />
        <TouchableOpacity style={[styles.sendBtn, (!texto.trim() || sending) && { opacity: 0.5 }]} onPress={enviar} disabled={!texto.trim() || sending}>
          <Text style={styles.sendBtnText}>{sending ? '...' : 'Enviar'}</Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  container: { flex: 1, backgroundColor: colors.paper },
  headerWrap: {
    paddingHorizontal: 18,
    paddingTop: 14,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.paper, padding: 24 },
  messages: { flex: 1 },
  messagesContent: { padding: 16, gap: 8 },
  empty: { textAlign: 'center', color: colors.muted, marginTop: 40, fontSize: 13 },
  bubble: { maxWidth: '82%', borderRadius: radius.lg, paddingHorizontal: 13, paddingVertical: 10 },
  bubbleMine: { alignSelf: 'flex-end', backgroundColor: colors.blue, borderBottomRightRadius: 6 },
  bubbleOther: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderBottomLeftRadius: 6,
  },
  bubbleText: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  bubbleTextMine: { color: colors.white },
  bubbleTime: { fontSize: 10, color: colors.muted, marginTop: 4, alignSelf: 'flex-end' },
  bubbleTimeMine: { color: 'rgba(255,255,255,0.75)' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    padding: 12,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 120,
    backgroundColor: colors.paper,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.ink,
  },
  sendBtn: {
    height: 44,
    borderRadius: radius.md,
    paddingHorizontal: 18,
    justifyContent: 'center',
    backgroundColor: colors.yellow,
  },
  sendBtnText: { color: colors.navy, fontWeight: '900', fontSize: 13 },
  callBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.greenSoft,
  },
  callBtnText: { color: colors.green, fontSize: 11, fontWeight: '900' },
  link: { color: colors.blue, fontWeight: '800' },
})
