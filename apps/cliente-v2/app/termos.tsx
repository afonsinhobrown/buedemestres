import { useEffect, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, SafeAreaView, StatusBar } from 'react-native'
import { ScreenHeader } from '@/components/v2'
import { colors, radius } from '@/lib/theme'
import { supabase } from '@/lib/supabase'

export default function TermosScreen() {
  const [loading, setLoading] = useState(true)
  const [terms, setTerms] = useState<{ title: string; content: string; version: string } | null>(null)

  useEffect(() => {
    supabase
      .from('terms_versions')
      .select('title, content, version')
      .eq('audience', 'client')
      .eq('is_current', true)
      .maybeSingle()
      .then(({ data }) => {
        setTerms(data || null)
        setLoading(false)
      })
  }, [])

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <View style={styles.headerWrap}>
        <ScreenHeader title={terms?.title || 'Termos e Condições'} subtitle={`Versão ${terms?.version || '1.0'}`} />
      </View>
      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.blue} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <Text style={styles.body}>{terms?.content || 'Termos indisponíveis.'}</Text>
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  headerWrap: { paddingHorizontal: 18, paddingTop: 18 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { paddingHorizontal: 18, paddingBottom: 32 },
  card: {
    padding: 18,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  body: { color: colors.ink, fontSize: 13, lineHeight: 21 },
})
