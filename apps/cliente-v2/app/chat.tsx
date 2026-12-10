import { useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  SafeAreaView,
  StatusBar,
} from 'react-native'
import { Alert } from '../lib/alertCompat'
import { useLocalSearchParams } from 'expo-router'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/useAuthStore'
import { validateAntiPhoneBypass } from '@/lib/antiPhoneBypass'
import { ScreenHeader } from '@/components/v2'
import { colors, radius } from '@/lib/theme'

type Message = {
  id: string
  sender_id: string
  body: string | null
  created_at: string
}

export default function ChatScreen() {
  const params = useLocalSearchParams<{ jobId?: string; requestId?: string }>()
  const jobId = params.jobId || params.requestId || ''
  const user = useAuthStore((s) => s.user)
  const profile = useAuthStore((s) => s.profile)
  const userId = user?.id || profile?.id || ''

  const [loading, setLoading] = useState(true)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [texto, setTexto] = useState('')
  const [sending, setSending] = useState(false)
  const scrollRef = useRef<ScrollView>(null)

  useEffect(() => {
    if (!jobId || !userId) {
      setLoading(false)
      return
    }

    let channel: ReturnType<typeof supabase.channel> | null = null
    let pollTimer: ReturnType<typeof setInterval> | null = null

    const carregar = async () => {
      const { data: job } = await supabase
        .from('jobs')
        .select('id, request_id, client_id, provider_id')
        .or(`id.eq.${jobId},request_id.eq.${jobId}`)
        .maybeSingle()

      if (!job) {
        Alert.alert('Erro', 'Trabalho não encontrado para conversa.')
        setLoading(false)
        return
      }

      const { data: conversation, error } = await supabase
        .from('conversations')
        .upsert(
          {
            client_id: job.client_id,
            provider_id: job.provider_id,
            request_id: job.request_id,
            last_message_at: new Date().toISOString(),
          },
          { onConflict: 'client_id,provider_id,request_id' }
        )
        .select('id')
        .single()

      if (error || !conversation) {
        Alert.alert('Erro', 'Não foi possível abrir a conversa.')
        setLoading(false)
        return
      }

      setConversationId(conversation.id)

      const recarregar = async () => {
        const { data: msgs } = await supabase
          .from('messages')
          .select('id, sender_id, body, created_at')
          .eq('conversation_id', conversation.id)
          .order('created_at', { ascending: true })
        setMessages((msgs as Message[]) || [])
      }

      await recarregar()
      setLoading(false)

      await supabase
        .from('messages')
        .update({ read_at: new Date().toISOString() })
        .eq('conversation_id', conversation.id)
        .neq('sender_id', userId)
        .is('read_at', null)

      channel = supabase
        .channel(`chat_${conversation.id}_${Date.now()}`)
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'messages',
            filter: `conversation_id=eq.${conversation.id}`,
          },
          (payload) => {
            setMessages((prev) => [...prev, payload.new as Message])
            setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50)
          }
        )
        .subscribe()

      // Fallback: o Realtime pode não estar activo para a tabela messages.
      pollTimer = setInterval(recarregar, 3000)
    }

    carregar()

    return () => {
      if (pollTimer) clearInterval(pollTimer)
      if (channel) supabase.removeChannel(channel)
    }
  }, [jobId, userId])

  const enviar = async () => {
    const body = texto.trim()
    if (!body || !conversationId || !userId) return

    const validation = validateAntiPhoneBypass(body)
    if (!validation.isValid) {
      Alert.alert('Aviso de Segurança', validation.errorMessage || 'Não é permitido partilhar contactos.')
      return
    }

    try {
      setSending(true)
      setTexto('')
      const { error } = await supabase.from('messages').insert({
        conversation_id: conversationId,
        sender_id: userId,
        body,
      })
      if (error) throw error
      await supabase
        .from('conversations')
        .update({ last_message_at: new Date().toISOString() })
        .eq('id', conversationId)
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50)
    } catch (err: any) {
      setTexto(body)
      Alert.alert('Erro', err.message || 'Não foi possível enviar a mensagem.')
    } finally {
      setSending(false)
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.surface} />
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.headerWrap}>
        <ScreenHeader title="Mensagens" subtitle="🔒 Conversa segura dentro da plataforma" />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.blue} />
        </View>
      ) : (
        <ScrollView
          ref={scrollRef}
          style={styles.messages}
          contentContainerStyle={styles.messagesContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
        >
          {messages.length === 0 ? (
            <Text style={styles.empty}>Ainda não há mensagens. Escreve a primeira.</Text>
          ) : (
            messages.map((message) => {
              const mine = message.sender_id === userId
              return (
                <View key={message.id} style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleOther]}>
                  <Text style={[styles.bubbleText, mine && styles.bubbleTextMine]}>{message.body}</Text>
                  <Text style={[styles.bubbleTime, mine && styles.bubbleTimeMine]}>
                    {new Date(message.created_at).toLocaleTimeString('pt-MZ', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
              )
            })
          )}
        </ScrollView>
      )}

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          placeholder="Escreve uma mensagem..."
          placeholderTextColor={colors.muted}
          value={texto}
          onChangeText={setTexto}
          multiline
        />
        <TouchableOpacity
          style={[styles.sendBtn, (!texto.trim() || sending) && { opacity: 0.5 }]}
          onPress={enviar}
          disabled={!texto.trim() || sending}
        >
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
