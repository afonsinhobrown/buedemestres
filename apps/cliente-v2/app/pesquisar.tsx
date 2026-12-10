import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, SafeAreaView, StatusBar, ActivityIndicator } from 'react-native'
import { router } from 'expo-router'
import { Button, ScreenHeader, SectionHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'
import { supabase } from '@/lib/supabase'
import { useEffect, useMemo, useState } from 'react'

const maisProcurados = [
  { id: 'eletricista', nome: 'Electricista', icone: '⚡' },
  { id: 'canalizador', nome: 'Canalizador', icone: '🚿' },
  { id: 'pintor', nome: 'Pintor', icone: '🎨' },
  { id: 'carpinteiro', nome: 'Carpinteiro', icone: '🪚' },
]

// Categorias do pedido imediato, com palavras que o cliente costuma escrever.
const categoriasPesquisa = [
  { slug: 'mecanico', emoji: '🚗', nome: 'Mecânico', palavras: 'carro viatura automovel motor travoes bateria pneu oleo socorro reboque avaria mecanica' },
  { slug: 'electricista', emoji: '⚡', nome: 'Electricista', palavras: 'eletricista luz energia tomada interruptor lampada disjuntor curto circuito quadro electrico eletrico cabo' },
  { slug: 'canalizador', emoji: '🚿', nome: 'Canalizador', palavras: 'agua fuga torneira sanita autoclismo entupimento entupido cano tubo esgoto ralo pia' },
  { slug: 'pedreiro', emoji: '🧱', nome: 'Pedreiro', palavras: 'obra reboco fissura parede muro cimento tijolo' },
  { slug: 'pintor', emoji: '🎨', nome: 'Pintor', palavras: 'pintura pintar parede tecto teto tinta retoque' },
  { slug: 'carpinteiro', emoji: '🪚', nome: 'Carpinteiro', palavras: 'madeira movel moveis porta armario janela' },
  { slug: 'chaveiro', emoji: '🔑', nome: 'Chaveiro / Serralheiro', palavras: 'chave fechadura portao serralharia cadeado copia' },
  { slug: 'limpeza', emoji: '🧹', nome: 'Limpeza', palavras: 'limpar casa escritorio pos obra faxina' },
  { slug: 'jardinagem', emoji: '🌿', nome: 'Jardineiro', palavras: 'jardim relva poda arvore plantas' },
  { slug: 'mudancas', emoji: '📦', nome: 'Mudanças', palavras: 'mudanca transporte carga frete' },
]

// Categorias raiz do catálogo (service_catalog.category_id)
const nomeRaiz: Record<number, string> = {
  1: 'Automóvel',
  7: 'Construção e reparações',
  17: 'Educação',
  25: 'Tecnologia',
  30: 'Casa e limpeza',
  35: 'Beleza e bem-estar',
  41: 'Eventos',
  47: 'Frio e electrodomésticos',
  51: 'Moda',
}

type ServicoCatalogo = {
  id: string
  name: string
  category_id: number
  pricing_mode: string
  fixed_labor_amount: number | null
  min_labor: number | null
  max_labor: number | null
  description: string | null
}

const normalizar = (texto: string) =>
  texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()

// Todas as palavras escritas têm de aparecer no texto (em qualquer ordem).
const corresponde = (termos: string[], alvo: string) => {
  const t = normalizar(alvo)
  return termos.every((termo) => t.includes(termo))
}

const formatarPreco = (s: ServicoCatalogo) => {
  const mt = (v: number) => `MT ${Number(v).toLocaleString('pt-MZ')}`
  if (s.fixed_labor_amount != null) return mt(s.fixed_labor_amount)
  if (s.min_labor != null && s.max_labor != null && s.min_labor !== s.max_labor) return `${mt(s.min_labor)} – ${mt(s.max_labor)}`
  if (s.min_labor != null) return s.pricing_mode === 'hourly' ? `${mt(s.min_labor)} / hora` : mt(s.min_labor)
  return 'Sob orçamento'
}

export default function PesquisarScreen() {
  const [query, setQuery] = useState('')
  const [servicos, setServicos] = useState<ServicoCatalogo[]>([])
  const [aCarregar, setACarregar] = useState(true)

  useEffect(() => {
    let vivo = true
    supabase
      .from('service_catalog')
      .select('id, name, category_id, pricing_mode, fixed_labor_amount, min_labor, max_labor, description')
      .eq('active', true)
      .order('name')
      .then(({ data }) => {
        if (!vivo) return
        // "Diagnóstico / orçamento" existe em todas as categorias com o mesmo nome;
        // na pesquisa não ajuda a escolher, por isso fica de fora.
        if (data) setServicos((data as ServicoCatalogo[]).filter((s) => normalizar(s.name) !== 'diagnostico / orcamento'))
        setACarregar(false)
      })
    return () => { vivo = false }
  }, [])

  const termos = useMemo(() => normalizar(query).split(/\s+/).filter((t) => t.length > 0), [query])
  const pesquisando = termos.length > 0

  const categoriasEncontradas = useMemo(
    () => (pesquisando ? categoriasPesquisa.filter((c) => corresponde(termos, `${c.nome} ${c.palavras}`)) : []),
    [termos, pesquisando]
  )

  const servicosEncontrados = useMemo(
    () =>
      pesquisando
        ? servicos
            .filter((s) => corresponde(termos, `${s.name} ${s.description || ''} ${nomeRaiz[s.category_id] || ''}`))
            .slice(0, 30)
        : [],
    [termos, pesquisando, servicos]
  )

  const semResultados = pesquisando && !aCarregar && categoriasEncontradas.length === 0 && servicosEncontrados.length === 0

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <ScreenHeader title="Pesquisar" subtitle="Encontra o serviço de que precisas" />

          <View style={styles.searchBar}>
            <Text style={styles.searchIcon}>⌕</Text>
            <TextInput
              style={styles.searchInput}
              placeholder="Ex: instalar tomada, torneira, pneu..."
              placeholderTextColor={colors.muted}
              value={query}
              onChangeText={setQuery}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              autoFocus
            />
            {query.length > 0 && (
              <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel="Limpar pesquisa" style={styles.clearBtn}>
                <Text style={styles.clearText}>✕</Text>
              </TouchableOpacity>
            )}
          </View>

          {!pesquisando && (
            <>
              <SectionHeader title="Mais procurados" actionLabel="Ver tudo" onAction={() => router.push('/categorias')} />
              <View style={styles.categoriesGrid}>
                {maisProcurados.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    style={styles.categoryCard}
                    onPress={() => router.push(`/pedido/novo?categoria=${cat.id}`)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`Pedir ${cat.nome}`}
                  >
                    <View style={styles.iconBox}>
                      <Text style={styles.iconEmoji}>{cat.icone}</Text>
                    </View>
                    <Text style={styles.categoryName}>{cat.nome}</Text>
                    <Text style={styles.arrow}>→</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}

          {categoriasEncontradas.length > 0 && (
            <>
              <Text style={styles.groupTitle}>Categorias</Text>
              {categoriasEncontradas.map((c) => (
                <TouchableOpacity
                  key={c.slug}
                  style={styles.resultRow}
                  onPress={() => router.push(`/pedido/novo?categoria=${c.slug}`)}
                  activeOpacity={0.8}
                >
                  <View style={styles.iconBox}>
                    <Text style={styles.iconEmoji}>{c.emoji}</Text>
                  </View>
                  <Text style={[styles.resultName, { flex: 1 }]}>{c.nome}</Text>
                  <Text style={styles.arrow}>→</Text>
                </TouchableOpacity>
              ))}
            </>
          )}

          {servicosEncontrados.length > 0 && (
            <>
              <Text style={[styles.groupTitle, categoriasEncontradas.length > 0 && { marginTop: 14 }]}>Serviços</Text>
              {servicosEncontrados.map((s) => (
                <TouchableOpacity
                  key={s.id}
                  style={styles.resultRow}
                  onPress={() => router.push(`/pedido/novo?servico=${s.id}`)}
                  activeOpacity={0.8}
                >
                  <View style={styles.iconBox}>
                    <Text style={styles.iconEmoji}>🛠️</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resultName}>{s.name}</Text>
                    <Text style={styles.resultMeta}>{nomeRaiz[s.category_id] || 'Serviço'} · {formatarPreco(s)}</Text>
                  </View>
                  <Text style={styles.arrow}>→</Text>
                </TouchableOpacity>
              ))}
            </>
          )}

          {pesquisando && aCarregar && categoriasEncontradas.length === 0 && (
            <ActivityIndicator color={colors.blue} style={{ marginTop: 24 }} />
          )}

          {semResultados && (
            <View style={styles.emptyBox}>
              <View style={styles.emptyIcon}>
                <Text style={{ fontSize: 24 }}>🔎</Text>
              </View>
              <Text style={styles.emptyTitle}>Nada encontrado para “{query.trim()}”</Text>
              <Text style={styles.emptyText}>
                Tenta outra palavra (ex: torneira, tomada, pneu) ou escolhe a categoria e descreve o problema.
              </Text>
              <Button label="Ver categorias" onPress={() => router.push('/categorias')} style={{ alignSelf: 'stretch' }} />
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 18, paddingBottom: 32 },
  // Em tablet a coluna não estica a largura toda
  inner: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  searchBar: {
    height: 54,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 20,
    ...shadows.card,
  },
  searchIcon: { fontSize: 20, color: colors.muted },
  searchInput: {
    flex: 1,
    height: '100%',
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
    outlineStyle: 'none',
  } as any,
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: { fontSize: 12, fontWeight: '900', color: colors.muted },
  groupTitle: {
    fontSize: 11,
    fontWeight: '900',
    color: colors.muted,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  categoriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 10,
  },
  categoryCard: {
    width: '48.5%',
    minHeight: 74,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  iconBox: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconEmoji: { fontSize: 19 },
  categoryName: { flex: 1, fontSize: 12, fontWeight: '900', color: colors.ink },
  arrow: { fontSize: 15, color: colors.muted, fontWeight: '800', marginLeft: 6 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 9,
  },
  resultName: { fontSize: 13, fontWeight: '900', color: colors.ink },
  resultMeta: { fontSize: 11, color: colors.muted, marginTop: 3, fontWeight: '600' },
  emptyBox: {
    alignItems: 'center',
    padding: 24,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 15, fontWeight: '900', color: colors.ink, textAlign: 'center' },
  emptyText: {
    marginTop: 5,
    marginBottom: 16,
    maxWidth: 300,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
  },
})
