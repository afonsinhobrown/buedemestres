import { useEffect, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, SafeAreaView, StatusBar } from 'react-native'
import { router } from 'expo-router'
import { supabase } from '@/lib/supabase'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

type Topic = {
  id: string
  title: string
  symptoms: string | null
  steps: string[]
  category_slug: string
}

export default function AjudaBotScreen() {
  const [topics, setTopics] = useState<Topic[]>([])
  const [selected, setSelected] = useState<Topic | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase
      .from('support_bot_topics')
      .select('id, title, symptoms, steps, category_slug')
      .in('audience', ['both', 'client'])
      .eq('is_active', true)
      .order('sort_order')
      .then(({ data }) => {
        setTopics((data as Topic[]) || [])
        setLoading(false)
      })
  }, [])

  const abrirTicket = () => {
    if (!selected) return
    router.push({
      pathname: '/suporte',
      params: {
        assunto: selected.title,
        descricao: `${selected.title}. ${selected.symptoms || ''} Já tentei os passos do bot.`,
      },
    })
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <View style={styles.headerWrap}>
        <ScreenHeader
          title="Assistente de ajuda"
          subtitle="Escolhe o problema e vê como resolver."
          onBack={selected ? () => setSelected(null) : undefined}
        />
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.blue} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          {!selected ? (
            topics.map((topic) => (
              <TouchableOpacity key={topic.id} style={styles.topicCard} onPress={() => setSelected(topic)} activeOpacity={0.85}>
                <View style={styles.topicIcon}>
                  <Text style={{ fontSize: 17 }}>💡</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.topicTitle}>{topic.title}</Text>
                  {topic.symptoms ? <Text style={styles.topicSymptoms}>{topic.symptoms}</Text> : null}
                </View>
                <Text style={styles.arrow}>→</Text>
              </TouchableOpacity>
            ))
          ) : (
            <View style={styles.answerCard}>
              <Text style={styles.answerTitle}>{selected.title}</Text>
              {selected.symptoms ? <Text style={styles.answerSymptoms}>{selected.symptoms}</Text> : null}
              {(selected.steps || []).map((step, index) => (
                <View key={index} style={styles.stepRow}>
                  <Text style={styles.stepNumber}>{index + 1}</Text>
                  <Text style={styles.stepText}>{step}</Text>
                </View>
              ))}
              <Button label="Não resolveu? Abrir ticket" onPress={abrirTicket} style={{ marginTop: 8 }} />
              <Button label="Ver outros problemas" variant="ghost" onPress={() => setSelected(null)} style={{ marginTop: 10 }} />
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  headerWrap: { paddingHorizontal: 18, paddingTop: 18 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { paddingHorizontal: 18, gap: 9, paddingBottom: 32 },
  topicCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  topicIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topicTitle: { color: colors.ink, fontWeight: '900', fontSize: 13 },
  topicSymptoms: { color: colors.muted, fontSize: 11, marginTop: 3, lineHeight: 15 },
  arrow: { fontSize: 15, color: colors.muted, fontWeight: '800' },
  answerCard: {
    padding: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  answerTitle: { color: colors.ink, fontSize: 18, fontWeight: '900', marginBottom: 4 },
  answerSymptoms: { color: colors.muted, fontSize: 12, marginBottom: 14, lineHeight: 17 },
  stepRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  stepNumber: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.soft,
    color: colors.blue,
    textAlign: 'center',
    fontWeight: '900',
    lineHeight: 26,
    overflow: 'hidden',
  },
  stepText: { flex: 1, color: colors.ink, fontSize: 13, lineHeight: 19 },
})
