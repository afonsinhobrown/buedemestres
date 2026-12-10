import { useEffect, useMemo, useState } from 'react'
import { View, Text, TouchableOpacity, StyleSheet, ScrollView, ActivityIndicator } from 'react-native'
import { router } from 'expo-router'
import { Alert } from '../../lib/alertCompat'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../lib/useAuthStore'
import { fetchRegistrationStatus } from '../../lib/registration'
import { Button } from '../../components/v2'
import { colors, radius } from '../../lib/theme'

type Category = { id: number; parent_id: number | null; name: string; icon: string | null; sort_order: number }

const MAX_SERVICES = 10

export default function CadastroServicosScreen() {
  const user = useAuthStore((s) => s.user)
  const loadProfile = useAuthStore((s) => s.loadProfile)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [categories, setCategories] = useState<Category[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    if (!user?.id) return
    ;(async () => {
      const [{ data: cats }, { data: mine }, { data: pp }, status] = await Promise.all([
        supabase
          .from('categories')
          .select('id, parent_id, name, icon, sort_order')
          .eq('is_active', true)
          .order('sort_order')
          .order('name'),
        supabase.from('provider_categories').select('category_id').eq('provider_id', user.id),
        supabase.from('provider_profiles').select('primary_category_id').eq('profile_id', user.id).maybeSingle(),
        fetchRegistrationStatus(),
      ])
      setCategories((cats as Category[]) || [])
      // Só mostramos as escolhas anteriores se o mestre já as confirmou;
      // a categoria por defeito do registo não conta.
      if (status?.services) {
        const ids = (mine || []).map((r: any) => Number(r.category_id))
        const primary = Number(pp?.primary_category_id) || 0
        setSelected(primary && ids.includes(primary) ? [primary, ...ids.filter((i) => i !== primary)] : ids)
      }
      setLoading(false)
    })()
  }, [user?.id])

  const groups = useMemo(() => {
    const parents = categories.filter((c) => !c.parent_id)
    return parents.map((p) => ({
      parent: p,
      children: categories.filter((c) => c.parent_id === p.id),
    }))
  }, [categories])

  const nameOf = (id: number) => categories.find((c) => c.id === id)?.name || ''

  const toggle = (id: number) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= MAX_SERVICES) {
        Alert.alert('Limite', `Podes escolher até ${MAX_SERVICES} serviços.`)
        return prev
      }
      return [...prev, id]
    })
  }

  const makePrimary = (id: number) => setSelected((prev) => [id, ...prev.filter((x) => x !== id)])

  const guardar = async () => {
    if (selected.length === 0) {
      Alert.alert('Serviços', 'Escolhe pelo menos um serviço que prestas.')
      return
    }
    try {
      setSaving(true)
      const { error } = await supabase.rpc('provider_save_services', {
        p_categories: selected,
        p_primary: selected[0],
      })
      if (error) throw error
      await loadProfile().catch(() => {})
      const status = await fetchRegistrationStatus()
      if (status && !status.documents) router.replace('/verificacao')
      else router.replace('/cadastro')
    } catch (err: any) {
      Alert.alert('Não foi possível guardar', err?.message || 'Tenta novamente.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.blue} />
      </View>
    )
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <ScrollView contentContainerStyle={styles.content}>
        <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/cadastro'))}>
          <Text style={styles.back}>← Voltar</Text>
        </TouchableOpacity>
        <Text style={styles.step}>PASSO 2 DE 3</Text>
        <Text style={styles.title}>Serviços que prestas</Text>
        <Text style={styles.sub}>
          Abre cada área e marca o que sabes fazer. Só vais receber pedidos destes serviços.
        </Text>

        {selected.length > 0 ? (
          <View style={styles.summary}>
            <Text style={styles.summaryTitle}>Escolhidos ({selected.length})</Text>
            {selected.map((id, i) => (
              <View key={id} style={styles.summaryRow}>
                <Text style={styles.summaryName}>
                  {nameOf(id)}
                  {i === 0 ? '  · principal' : ''}
                </Text>
                {i !== 0 ? (
                  <TouchableOpacity onPress={() => makePrimary(id)}>
                    <Text style={styles.link}>Tornar principal</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {groups.map(({ parent, children }) => {
          const count = children.filter((c) => selected.includes(c.id)).length
          const isOpen = open === parent.id
          return (
            <View key={parent.id} style={styles.group}>
              <TouchableOpacity style={styles.groupHeader} onPress={() => setOpen(isOpen ? null : parent.id)}>
                <Text style={styles.groupTitle}>
                  {parent.icon ? `${parent.icon}  ` : ''}
                  {parent.name}
                </Text>
                <Text style={styles.groupMeta}>
                  {count > 0 ? `${count} ✓  ` : ''}
                  {isOpen ? '▲' : '▼'}
                </Text>
              </TouchableOpacity>
              {isOpen ? (
                <View style={styles.chips}>
                  {(children.length ? children : [parent]).map((c) => {
                    const active = selected.includes(c.id)
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => toggle(c.id)}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                          {active ? '✓ ' : ''}
                          {c.name}
                        </Text>
                      </TouchableOpacity>
                    )
                  })}
                </View>
              ) : null}
            </View>
          )
        })}
      </ScrollView>
      <View style={styles.footer}>
        <Button
          label={saving ? 'A guardar...' : 'Guardar e continuar'}
          onPress={guardar}
          disabled={saving || selected.length === 0}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingTop: 56, paddingBottom: 24 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.paper },
  back: { color: colors.blue, fontWeight: '800', fontSize: 14, marginBottom: 12 },
  step: { color: colors.blue, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '900', marginTop: 4, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 14 },
  summary: {
    backgroundColor: colors.soft,
    borderRadius: radius.md,
    padding: 12,
    marginBottom: 14,
  },
  summaryTitle: { color: colors.navy, fontWeight: '900', fontSize: 13, marginBottom: 6 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  summaryName: { color: colors.ink, fontSize: 13, fontWeight: '700', flex: 1 },
  link: { color: colors.blue, fontSize: 12, fontWeight: '800' },
  group: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
    overflow: 'hidden',
  },
  groupHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 14 },
  groupTitle: { color: colors.ink, fontWeight: '800', fontSize: 15 },
  groupMeta: { color: colors.blue, fontWeight: '800', fontSize: 12 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 14, paddingBottom: 14 },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.paper,
    borderRadius: radius.pill,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  chipActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { color: colors.ink, fontWeight: '700', fontSize: 13 },
  chipTextActive: { color: colors.white },
  footer: { padding: 16, paddingBottom: 28, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line },
})
