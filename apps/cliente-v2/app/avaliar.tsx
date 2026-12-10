import { View, Text, StyleSheet, TouchableOpacity, TextInput, ScrollView, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'
import { useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/useAuthStore'
import { Button, ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

const TAGS = [
  '⏱️ Pontual',
  '💰 Preço Justo',
  '🛠️ Trabalho Limpo',
  '⚡ Rápido e Eficiente',
  '🤝 Muito Profissional'
]

export default function AvaliarMestreScreen() {
  const params = useLocalSearchParams<{ jobId: string }>()
  const user = useAuthStore((s) => s.user)
  const [rating, setRating] = useState<number>(5)
  const [selectedTags, setSelectedTags] = useState<string[]>([])
  const [comentario, setComentario] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [concluido, setConcluido] = useState(false)

  const toggleTag = (tag: string) => {
    setSelectedTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    )
  }

  const handleSubmeter = async () => {
    if (!params.jobId) {
      Alert.alert('Erro', 'Identificador do serviço não encontrado.')
      return
    }

    setSubmitting(true)
    try {
      const { data: jobData, error: jobError } = await supabase
        .from('jobs')
        .select('id, provider_id, client_id, status')
        .or(`id.eq.${params.jobId},request_id.eq.${params.jobId}`)
        .maybeSingle()

      if (jobError || !jobData) {
        Alert.alert('Erro', 'Trabalho não encontrado para avaliação.')
        return
      }
      if (jobData.status !== 'completed') {
        Alert.alert('Ainda não é possível avaliar', 'A avaliação só fica disponível depois da confirmação da conclusão.')
        return
      }

      const fullComment = selectedTags.length > 0 
        ? `${selectedTags.join(', ')}. ${comentario}`.trim()
        : comentario.trim()

      const clientId = user?.id || jobData.client_id
      const providerId = jobData.provider_id

      const { error } = await supabase.from('reviews').insert({
        job_id: jobData.id,
        client_id: clientId,
        provider_id: providerId,
        rating: rating,
        comment: fullComment || null
      })

      if (error) {
        if (error.message?.includes('duplicate') || error.code === '23505') {
          Alert.alert('Já avaliaste', 'Já existe uma avaliação para este trabalho.')
          setConcluido(true)
          return
        }
        throw new Error(error.message)
      }

      setConcluido(true)
    } catch (err: any) {
      console.error('Erro na avaliação:', err)
      Alert.alert('Erro', err.message || 'Não foi possível guardar a avaliação.')
    } finally {
      setSubmitting(false)
    }
  }

  if (concluido) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.successContainer}>
          <View style={styles.successCard}>
            <View style={styles.successIcon}>
              <Text style={{ fontSize: 30 }}>🌟</Text>
            </View>
            <Text style={styles.successTitle}>Obrigado pela avaliação!</Text>
            <Text style={styles.successDesc}>
              O teu feedback ajuda a manter a comunidade do Bué de Mestres de confiança e com qualidade garantida.
            </Text>
            <Button label="Voltar ao início" onPress={() => router.replace('/')} style={{ alignSelf: 'stretch' }} />
          </View>
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
    <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <ScreenHeader
        title="Como correu o serviço?"
        subtitle="A tua avaliação ajuda o mestre e a comunidade"
        onBack={() => router.replace('/')}
      />

      {/* Estrelas */}
      <View style={styles.starsCard}>
        <Text style={styles.starsLabel}>CLASSIFICAÇÃO GERAL</Text>
        <View style={styles.starsRow}>
          {[1, 2, 3, 4, 5].map((star) => (
            <TouchableOpacity key={star} onPress={() => setRating(star)} activeOpacity={0.7}>
              <Text style={[styles.starEmoji, rating >= star ? styles.starFilled : styles.starEmpty]}>
                ⭐
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.ratingText}>
          {rating === 5 && 'Excepcional! Muito recomendado'}
          {rating === 4 && 'Muito bom, serviço de qualidade'}
          {rating === 3 && 'Razoável, cumpriu o pedido'}
          {rating === 2 && 'Abaixo do esperado'}
          {rating === 1 && 'Insatisfatório'}
        </Text>
      </View>

      {/* Tags de Destaque */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>O QUE MAIS SE DESTACOU?</Text>
        <View style={styles.tagsContainer}>
          {TAGS.map((tag) => {
            const isSelected = selectedTags.includes(tag)
            return (
              <TouchableOpacity
                key={tag}
                style={[styles.tag, isSelected && styles.tagSelected]}
                onPress={() => toggleTag(tag)}
                activeOpacity={0.8}
              >
                <Text style={[styles.tagText, isSelected && styles.tagTextSelected]}>
                  {tag}
                </Text>
              </TouchableOpacity>
            )
          })}
        </View>
      </View>

      {/* Comentário Livre */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>DEIXA UM COMENTÁRIO (OPCIONAL)</Text>
        <TextInput
          style={styles.textarea}
          placeholder="Descreve como foi a experiência com o mestre..."
          placeholderTextColor={colors.muted}
          multiline
          numberOfLines={4}
          value={comentario}
          onChangeText={setComentario}
          maxLength={300}
        />
        <Text style={styles.charCount}>{comentario.length}/300</Text>
      </View>

      {/* Botões de Ação */}
      <Button
        label={submitting ? 'A enviar…' : 'Enviar avaliação'}
        onPress={handleSubmeter}
        disabled={submitting}
      />

      <TouchableOpacity
        style={styles.btnSkip}
        onPress={() => router.replace('/')}
      >
        <Text style={styles.btnSkipText}>Saltar por agora</Text>
      </TouchableOpacity>
    </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 18, paddingBottom: 32 },
  starsCard: {
    alignItems: 'center',
    padding: 22,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 18,
    ...shadows.card,
  },
  starsLabel: { fontSize: 10, fontWeight: '900', color: colors.muted, letterSpacing: 1, marginBottom: 12 },
  starsRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  starEmoji: { fontSize: 36 },
  starFilled: { opacity: 1 },
  starEmpty: { opacity: 0.22 },
  ratingText: { fontSize: 13, fontWeight: '800', color: colors.ink },
  section: { marginBottom: 18 },
  sectionTitle: { fontSize: 10, fontWeight: '900', color: colors.muted, letterSpacing: 1, marginBottom: 10 },
  tagsContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  tagSelected: { backgroundColor: colors.navy, borderColor: colors.navy },
  tagText: { color: colors.ink, fontSize: 12, fontWeight: '800' },
  tagTextSelected: { color: colors.white },
  textarea: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    fontSize: 14,
    color: colors.ink,
    minHeight: 90,
    textAlignVertical: 'top',
  },
  charCount: { fontSize: 11, color: colors.muted, textAlign: 'right', marginTop: 4 },
  btnSkip: { paddingVertical: 14, alignItems: 'center' },
  btnSkipText: { color: colors.muted, fontWeight: '700', fontSize: 13 },
  successContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 18 },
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
    backgroundColor: '#FFF4CC',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  successTitle: { fontSize: 20, fontWeight: '900', color: colors.ink, textAlign: 'center', marginBottom: 6 },
  successDesc: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19, marginBottom: 18 },
})
