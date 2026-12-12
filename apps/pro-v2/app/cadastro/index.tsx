import { useCallback, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native'
import { router, useFocusEffect } from 'expo-router'
import { Button } from '../../components/v2'
import { colors, radius } from '../../lib/theme'
import { EMPTY_STATUS, fetchRegistrationStatus, RegistrationStatus, ultimoDiaOpcional } from '../../lib/registration'

type Step = {
  key: 'personal' | 'services' | 'documents'
  title: string
  description: string
  href: string
}

const STEPS: Step[] = [
  {
    key: 'personal',
    title: 'Dados pessoais',
    description: 'Nome completo, telemóvel e onde trabalhas.',
    href: '/cadastro/dados',
  },
  {
    key: 'services',
    title: 'Serviços que prestas',
    description: 'Escolhe as áreas em que trabalhas. Só recebes pedidos dessas áreas.',
    href: '/cadastro/servicos',
  },
  {
    key: 'documents',
    title: 'Documentos',
    description: 'Fotografia do BI (frente e verso) e uma selfie.',
    href: '/verificacao',
  },
]

export default function CadastroScreen() {
  const [status, setStatus] = useState<RegistrationStatus>(EMPTY_STATUS)
  const [loading, setLoading] = useState(true)

  useFocusEffect(
    useCallback(() => {
      let active = true
      setLoading(true)
      fetchRegistrationStatus().then((s) => {
        if (!active) return
        if (s) setStatus(s)
        setLoading(false)
      })
      return () => {
        active = false
      }
    }, [])
  )

  const next = STEPS.find((s) => !status[s.key])
  const docsLabel =
    status.documents_status === 'approved'
      ? 'Aprovados'
      : status.documents_status === 'pending'
        ? 'Enviados, em análise'
        : status.documents_status === 'rejected'
          ? 'Rejeitados, envia de novo'
          : null

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
        <Text style={styles.back}>← Voltar</Text>
      </TouchableOpacity>

      <Text style={styles.title}>O teu cadastro</Text>
      <Text style={styles.sub}>
        {status.required === false
          ? `Até ${ultimoDiaOpcional(status) ?? 'ao fim de fevereiro de 2027'} podes aceitar pedidos sem o cadastro completo. Depois disso, só com os 3 passos feitos.`
          : 'Podes usar a app à vontade, mas só podes aceitar pedidos depois de completar os 3 passos.'}
      </Text>

      {loading ? (
        <ActivityIndicator color={colors.blue} style={{ marginTop: 24 }} />
      ) : (
        <>
          {status.registration_complete ? (
            <View style={[styles.banner, { backgroundColor: colors.greenSoft }]}>
              <Text style={[styles.bannerText, { color: colors.green }]}>
                ✓ Cadastro completo. Já podes aceitar pedidos.
              </Text>
            </View>
          ) : null}

          {STEPS.map((step, index) => {
            const done = status[step.key]
            return (
              <TouchableOpacity
                key={step.key}
                style={styles.card}
                onPress={() => router.push(step.href as any)}
                accessibilityRole="button"
              >
                <View style={[styles.badge, done && styles.badgeDone]}>
                  <Text style={[styles.badgeText, done && { color: colors.white }]}>
                    {done ? '✓' : index + 1}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.cardTitle}>{step.title}</Text>
                  <Text style={styles.cardDesc}>{step.description}</Text>
                  {step.key === 'documents' && docsLabel ? (
                    <Text style={styles.cardState}>{docsLabel}</Text>
                  ) : null}
                </View>
                <Text style={styles.chevron}>{done ? 'Editar' : 'Fazer'} ›</Text>
              </TouchableOpacity>
            )
          })}

          {next ? (
            <Button
              label={`Continuar: ${next.title}`}
              onPress={() => router.push(next.href as any)}
              style={{ marginTop: 20 }}
            />
          ) : (
            <Button label="Ir para os pedidos" onPress={() => router.replace('/')} style={{ marginTop: 20 }} />
          )}
        </>
      )}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 20, paddingTop: 56, paddingBottom: 40 },
  back: { color: colors.blue, fontWeight: '800', fontSize: 14, marginBottom: 12 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '900', marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 18 },
  banner: { borderRadius: radius.md, padding: 14, marginBottom: 12 },
  bannerText: { fontWeight: '800', fontSize: 14 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    marginBottom: 10,
  },
  badge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeDone: { backgroundColor: colors.green },
  badgeText: { color: colors.blue, fontWeight: '900' },
  cardTitle: { color: colors.ink, fontWeight: '800', fontSize: 15 },
  cardDesc: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  cardState: { color: colors.blue, fontSize: 12, fontWeight: '700', marginTop: 4 },
  chevron: { color: colors.blue, fontWeight: '800', fontSize: 12 },
})
