import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, SafeAreaView, StatusBar, ActivityIndicator } from 'react-native'
import { router } from 'expo-router'
import { useAuthStore } from '@/lib/useAuthStore'
import { supabase } from '@/lib/supabase'
import { useEffect, useMemo, useState } from 'react'

const maisProcurados = [
  { id: 'eletricista', nome: 'Eletricista', icone: '⚡', bg: '#2444C8', text: '#FFFFFF', border: '#12163A' },
  { id: 'canalizador', nome: 'Canalizador', icone: '🔧', bg: '#FFC61A', text: '#12163A', border: '#12163A' },
  { id: 'pintor', nome: 'Pintor', icone: '🎨', bg: '#FFFFFF', text: '#12163A', border: '#2444C8', innerBorder: true },
  { id: 'carpinteiro', nome: 'Carpinteiro', icone: '🪚', bg: '#BF3A21', text: '#FFFFFF', border: '#12163A' },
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
  const { user, signOut } = useAuthStore()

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
      <StatusBar barStyle="dark-content" backgroundColor="#EDF0F2" />
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.inner}>
          <View style={styles.header}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Text style={styles.backArrow}>←</Text>
            </TouchableOpacity>
            <Text style={styles.title}>Pesquisar</Text>
            {user ? (
              <TouchableOpacity onPress={signOut} style={styles.logoutBtn}>
                <Text style={styles.logoutText}>Sair</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ width: 40 }} />
            )}
          </View>

          <TextInput
            style={styles.searchInput}
            placeholder="Ex: instalar tomada, torneira, pneu..."
            placeholderTextColor="#5B6472"
            value={query}
            onChangeText={setQuery}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="search"
            autoFocus
          />

          {!pesquisando && (
            <>
              <Text style={styles.sectionTitle}>Mais procurados</Text>
              <View style={styles.categoriesGrid}>
                {maisProcurados.map((cat, index) => {
                  const rotation = index % 2 === 0 ? '-1deg' : '1deg'
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      style={[
                        styles.categoryCard,
                        { backgroundColor: cat.bg, borderColor: cat.border, transform: [{ rotate: rotation }] }
                      ]}
                      onPress={() => router.push(`/pedido/novo?categoria=${cat.id}`)}
                      activeOpacity={0.8}
                    >
                      {cat.innerBorder && <View style={[styles.innerMoldura, { borderColor: cat.border }]} />}
                      <Text style={[styles.categoryIcon, { color: cat.text }]}>{cat.icone}</Text>
                      <Text style={[styles.categoryName, { color: cat.text }]}>{cat.nome}</Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
              <TouchableOpacity onPress={() => router.push('/categorias')} style={styles.linkBtn}>
                <Text style={styles.linkText}>Ver todas as categorias →</Text>
              </TouchableOpacity>
            </>
          )}

          {categoriasEncontradas.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Categorias</Text>
              {categoriasEncontradas.map((c) => (
                <TouchableOpacity
                  key={c.slug}
                  style={styles.resultRow}
                  onPress={() => router.push(`/pedido/novo?categoria=${c.slug}`)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.resultEmoji}>{c.emoji}</Text>
                  <Text style={[styles.resultName, { flex: 1 }]}>{c.nome}</Text>
                  <Text style={styles.resultArrow}>→</Text>
                </TouchableOpacity>
              ))}
            </>
          )}

          {servicosEncontrados.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, categoriasEncontradas.length > 0 && { marginTop: 16 }]}>Serviços</Text>
              {servicosEncontrados.map((s) => (
                <TouchableOpacity
                  key={s.id}
                  style={styles.resultRow}
                  onPress={() => router.push(`/pedido/novo?servico=${s.id}`)}
                  activeOpacity={0.8}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.resultName}>{s.name}</Text>
                    <Text style={styles.resultMeta}>{nomeRaiz[s.category_id] || 'Serviço'} · {formatarPreco(s)}</Text>
                  </View>
                  <Text style={styles.resultArrow}>→</Text>
                </TouchableOpacity>
              ))}
            </>
          )}

          {pesquisando && aCarregar && categoriasEncontradas.length === 0 && (
            <ActivityIndicator color="#2444C8" style={{ marginTop: 24 }} />
          )}

          {semResultados && (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyTitle}>Nada encontrado para “{query.trim()}”</Text>
              <Text style={styles.emptyText}>
                Tenta outra palavra (ex: torneira, tomada, pneu) ou escolhe a categoria e descreve o problema.
              </Text>
              <TouchableOpacity onPress={() => router.push('/categorias')} style={styles.emptyBtn} activeOpacity={0.8}>
                <Text style={styles.emptyBtnText}>Ver categorias</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#EDF0F2', // Cal
  },
  container: {
    flex: 1,
  },
  content: {
    padding: 24,
    paddingTop: 16,
    paddingBottom: 40,
  },
  // Em tablet a coluna não estica a largura toda
  inner: {
    width: '100%',
    maxWidth: 640,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  backArrow: {
    fontSize: 28,
    color: '#12163A',
  },
  title: {
    fontSize: 21,
    fontWeight: '900',
    color: '#12163A', // Tinta
    letterSpacing: -1,
  },
  logoutBtn: {
    backgroundColor: '#BF3A21',
    borderRadius: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 2,
    borderColor: '#12163A',
  },
  logoutText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  searchInput: {
    height: 60,
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 16,
    fontSize: 17,
    color: '#12163A',
    borderWidth: 2,
    borderColor: '#2444C8',
    marginBottom: 32,
    shadowColor: '#12163A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 0,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: '#12163A',
    marginBottom: 12,
  },
  categoriesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
  },
  categoryCard: {
    width: '48%',
    borderRadius: 4,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    marginBottom: 16,
    minHeight: 100,
  },
  innerMoldura: {
    ...StyleSheet.absoluteFillObject,
    margin: 4,
    borderWidth: 2,
    borderRadius: 2,
  },
  categoryIcon: {
    fontSize: 28,
    marginBottom: 8,
  },
  categoryName: {
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'center',
    textTransform: 'uppercase',
  },
  linkBtn: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  linkText: {
    color: '#2444C8',
    fontWeight: '800',
    fontSize: 15,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#12163A',
    borderRadius: 4,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  resultEmoji: {
    fontSize: 22,
    marginRight: 12,
  },
  resultName: {
    fontSize: 15,
    fontWeight: '800',
    color: '#12163A',
  },
  resultMeta: {
    fontSize: 13,
    color: '#5B6472',
    marginTop: 2,
    fontWeight: '600',
  },
  resultArrow: {
    fontSize: 20,
    fontWeight: '900',
    color: '#12163A',
    marginLeft: 12,
  },
  emptyBox: {
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#12163A',
    borderRadius: 4,
    padding: 16,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#12163A',
    marginBottom: 6,
  },
  emptyText: {
    fontSize: 14,
    color: '#5B6472',
    lineHeight: 20,
    marginBottom: 12,
  },
  emptyBtn: {
    alignSelf: 'flex-start',
    backgroundColor: '#2444C8',
    borderWidth: 2,
    borderColor: '#12163A',
    borderRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  emptyBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 14,
  },
})
