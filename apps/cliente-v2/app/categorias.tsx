import { View, Text, StyleSheet, TouchableOpacity, ScrollView, SafeAreaView, StatusBar } from 'react-native'
import { router } from 'expo-router'
import { ScreenHeader } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

const categorias = [
  { id: 'mecanico', nome: 'Mecânico', icone: '🚗', desc: 'Avaria mecânica, motor, travões, socorro' },
  { id: 'eletricista', nome: 'Electricista', icone: '⚡', desc: 'Instalações, avarias, quadros eléctricos' },
  { id: 'canalizador', nome: 'Canalizador', icone: '🚿', desc: 'Fugas, desentupimentos, torneiras' },
  { id: 'pedreiro', nome: 'Pedreiro', icone: '🧱', desc: 'Obras rápidas, reboco, fissuras' },
  { id: 'pintor', nome: 'Pintor', icone: '🎨', desc: 'Interiores, exteriores, retoques' },
  { id: 'carpinteiro', nome: 'Carpinteiro', icone: '🪚', desc: 'Móveis, portas, decks' },
  { id: 'limpeza', nome: 'Limpeza', icone: '🧹', desc: 'Residencial, pós-obra, escritórios' },
  { id: 'jardineiro', nome: 'Jardineiro', icone: '🌿', desc: 'Poda, plantio, manutenção' },
  { id: 'mudancas', nome: 'Mudanças', icone: '📦', desc: 'Transporte, embalagem, montagem' },
  { id: 'chaveiro', nome: 'Chaveiro / Serralheiro', icone: '🔑', desc: 'Fechaduras, portões, cópias' },
]

export default function CategoriasScreen() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <ScreenHeader title="Categorias" subtitle="Escolhe o tipo de serviço de que precisas" />

          <TouchableOpacity
            style={styles.searchBar}
            onPress={() => router.push('/pesquisar')}
            activeOpacity={0.9}
            accessibilityRole="button"
            accessibilityLabel="Pesquisar um serviço"
          >
            <Text style={styles.searchIcon}>⌕</Text>
            <Text style={styles.searchText}>Pesquisar um serviço...</Text>
          </TouchableOpacity>

          <View style={styles.list}>
            {categorias.map((cat) => (
              <TouchableOpacity
                key={cat.id}
                style={styles.row}
                onPress={() => router.push(`/pedido/novo?categoria=${cat.id}`)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Pedir ${cat.nome}`}
              >
                <View style={styles.iconBox}>
                  <Text style={styles.iconEmoji}>{cat.icone}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.name}>{cat.nome}</Text>
                  <Text style={styles.desc}>{cat.desc}</Text>
                </View>
                <Text style={styles.arrow}>→</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 18, paddingBottom: 32 },
  inner: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  searchBar: {
    height: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginBottom: 16,
    ...shadows.card,
  },
  searchIcon: { fontSize: 20, color: colors.muted },
  searchText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.muted },
  list: {
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconEmoji: { fontSize: 21 },
  name: { fontSize: 14, fontWeight: '900', color: colors.ink },
  desc: { fontSize: 11, color: colors.muted, marginTop: 2, lineHeight: 15 },
  arrow: { fontSize: 15, color: colors.muted, fontWeight: '800' },
})
