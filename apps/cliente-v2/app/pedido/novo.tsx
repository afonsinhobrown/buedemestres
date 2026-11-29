import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput, ActivityIndicator, Image } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { mostrarConfirmacao } from '@/lib/alerts'
import { useState, useEffect } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import * as Location from 'expo-location'
import { useAuthStore } from '@/lib/useAuthStore'
import { validateAntiPhoneBypass } from '@/lib/antiPhoneBypass'
import MapaSelecao from '../../components/MapaSelecao'
import { supabase } from '@/lib/supabase'

// Categorias disponíveis para pedido imediato (on-demand) alinhadas com a base de dados
export const CATEGORIAS_IMEDIATAS = [
  { id: 2, slug: 'mecanico', emoji: '🚗', nome: 'Mecânico', desc: 'Avaria, motor, travões, socorro' },
  { id: 11, slug: 'electricista', emoji: '⚡', nome: 'Electricista', desc: 'Instalações, avarias, curto-circuito' },
  { id: 10, slug: 'canalizador', emoji: '🚿', nome: 'Canalizador', desc: 'Fugas de água, torneiras, entupimentos' },
  { id: 8, slug: 'pedreiro', emoji: '🧱', nome: 'Pedreiro', desc: 'Obras rápidas, reboco, fissuras' },
  { id: 12, slug: 'pintor', emoji: '🎨', nome: 'Pintor', desc: 'Paredes, tetos, retoques' },
  { id: 9, slug: 'carpinteiro', emoji: '🪚', nome: 'Carpinteiro', desc: 'Móveis, portas, fechaduras' },
  { id: 13, slug: 'chaveiro', emoji: '🔑', nome: 'Chaveiro / Serralheiro', desc: 'Fechaduras, portões, cópias' },
  { id: 31, slug: 'limpeza', emoji: '🧹', nome: 'Limpeza', desc: 'Residencial, escritórios, pós-obra' },
  { id: 32, slug: 'jardinagem', emoji: '🌿', nome: 'Jardineiro', desc: 'Poda, relva, manutenção' },
  { id: 33, slug: 'mudancas', emoji: '📦', nome: 'Mudanças', desc: 'Transporte e cargas' },
]

export default function NovoPedidoImediatoScreen() {
  const queryParams = useLocalSearchParams<{ categoria?: string }>()
  const profile = useAuthStore(s => s.profile)
  const loadProfile = useAuthStore(s => s.loadProfile)

  const [step, setStep] = useState<'categoria' | 'descricao' | 'localizacao'>('categoria')
  const [categoria, setCategoria] = useState<typeof CATEGORIAS_IMEDIATAS[0] | null>(null)
  const [descricao, setDescricao] = useState('')
  const [referencia, setReferencia] = useState('')
  const [urgencia, setUrgencia] = useState<'sos' | 'today' | null>(null)
  const [bypassError, setBypassError] = useState<string | null>(null)
  const [refBypassError, setRefBypassError] = useState<string | null>(null)
  const [location, setLocation] = useState<Location.LocationObject | null>(null)
  const [isLocating, setIsLocating] = useState(false)
  const [isResolvingAddress, setIsResolvingAddress] = useState(false)
  const [addressInfo, setAddressInfo] = useState<{
    rua: string
    bairro: string
    cidade: string
    completo: string
  } | null>(null)
  const [ruaManual, setRuaManual] = useState('')
  const [bairroManual, setBairroManual] = useState('')

  type ServicoCatalogo = {
    id: string
    slug: string
    name: string
    category_id: number
    pricing_mode: string
    fixed_labor_amount: number | null
    min_labor: number | null
    max_labor: number | null
    duration_min: number | null
    description: string | null
  }
  const [servicosPreco, setServicosPreco] = useState<ServicoCatalogo[]>([])

  useEffect(() => {
    let vivo = true
    supabase
      .from('service_catalog')
      .select('id, slug, name, category_id, pricing_mode, fixed_labor_amount, min_labor, max_labor, duration_min, description')
      .eq('active', true)
      .not('min_labor', 'is', null)
      .order('category_id')
      .order('name')
      .then(({ data }) => {
        if (vivo && data) setServicosPreco(data as ServicoCatalogo[])
      })
    return () => { vivo = false }
  }, [])

  // Carregar dados de perfil se ainda não carregados
  useEffect(() => {
    if (!profile) {
      loadProfile()
    }
  }, [profile])

  // Pré-selecionar categoria se foi passada via URL
  useEffect(() => {
    if (queryParams.categoria) {
      const param = queryParams.categoria.toLowerCase()
      const found = CATEGORIAS_IMEDIATAS.find(c =>
        c.slug === param ||
        c.id.toString() === param ||
        (param === 'eletricista' && c.slug === 'electricista') ||
        (param === 'jardineiro' && c.slug === 'jardinagem')
      )
      if (found) {
        setCategoria(found)
        setStep('descricao')
      }
    }
  }, [queryParams.categoria])

  const formatarPrecoServico = (servico: ServicoCatalogo) => {
    const mt = (valor: number) => `MT ${Number(valor).toLocaleString('pt-MZ')}`
    if (servico.fixed_labor_amount != null) return `${mt(servico.fixed_labor_amount)} (preço fixo)`
    if (servico.min_labor != null && servico.max_labor != null && servico.min_labor !== servico.max_labor) {
      return `${mt(servico.min_labor)} – ${mt(servico.max_labor)}`
    }
    if (servico.min_labor != null) {
      return servico.pricing_mode === 'hourly' ? `${mt(servico.min_labor)} / hora` : `${mt(servico.min_labor)}`
    }
    return 'Orçamento'
  }

  const selecionarServico = (servico: ServicoCatalogo) => {
    const preco = formatarPrecoServico(servico)
    setCategoria({
      id: servico.category_id,
      slug: servico.slug,
      emoji: '💰',
      nome: servico.name,
      desc: preco,
    })
    // O preço fica visível na tabela e no categoria; não entra na descrição
    // livre porque o validador anti-bypass bloqueia algarismos no texto.
    const detalhe = (servico.description || '').replace(/[0-9]/g, '').trim()
    setDescricao(`${servico.name}.${detalhe ? ` ${detalhe}` : ''}`)
    setBypassError(null)
    setStep('descricao')
  }

  const handleDescricaoChange = (text: string) => {
    setDescricao(text)
    const validation = validateAntiPhoneBypass(text)
    if (!validation.isValid) {
      setBypassError(validation.errorMessage || 'Não é permitido partilhar contactos.')
    } else {
      setBypassError(null)
    }
  }

  const handleReferenciaChange = (text: string) => {
    setReferencia(text)
    const validation = validateAntiPhoneBypass(text)
    if (!validation.isValid) {
      setRefBypassError(validation.errorMessage || 'Não é permitido partilhar contactos.')
    } else {
      setRefBypassError(null)
    }
  }

  // Obter nome da rua/avenida via OpenStreetMap Nominatim
  const resolverMorada = async (latitude: number, longitude: number) => {
    setIsResolvingAddress(true)
    try {
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${latitude}&lon=${longitude}&zoom=18&addressdetails=1`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 6000)

      const response = await fetch(url, {
        headers: { 'User-Agent': 'BueDeMestres-App/1.0' },
        signal: controller.signal
      })
      clearTimeout(timeoutId)

      if (response.ok) {
        const data = await response.json()
        const addr = data.address || {}

        const rua = addr.road || addr.street || addr.pedestrian || addr.footway || addr.path || 'Rua indicada no mapa'
        const bairro = addr.suburb || addr.neighbourhood || addr.residential || addr.quarter || addr.subdistrict || addr.district || ''
        const cidade = addr.city || addr.town || addr.municipality || 'Localização atual'

        const bairroFormatado = bairro ? bairro : cidade

        setAddressInfo({
          rua,
          bairro: bairroFormatado,
          cidade,
          completo: data.display_name || (rua ? `${rua}, ${bairroFormatado}` : cidade)
        })
      } else {
        setAddressInfo({
          rua: 'Rua indicada no mapa',
          bairro: 'Localização atual',
          cidade: 'Localização atual',
          completo: 'Localização GPS indicada'
        })
      }
    } catch {
      setAddressInfo({
        rua: 'Rua indicada no mapa',
        bairro: 'Localização atual',
        cidade: 'Localização atual',
        completo: 'Localização GPS indicada'
      })
    } finally {
      setIsResolvingAddress(false)
    }
  }

  // Quando o utilizador corrige a rua/bairro, recalculamos as coordenadas a partir
  // do texto indicado para o mestre não ser enviado para o centro da cidade.
  const geocodificarMorada = async (rua: string, bairro: string) => {
    const consulta = [rua, bairro, 'Maputo'].filter(Boolean).join(', ')
    if (!consulta.trim()) return null
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(consulta)}`
      const controller = new AbortController()
      const timeoutId = setTimeout(() => controller.abort(), 6000)
      const response = await fetch(url, {
        headers: { 'User-Agent': 'BueDeMestres-App/1.0' },
        signal: controller.signal
      })
      clearTimeout(timeoutId)
      if (!response.ok) return null
      const dados = await response.json()
      const ponto = Array.isArray(dados) ? dados[0] : null
      const lat = Number(ponto?.lat)
      const lon = Number(ponto?.lon)
      return Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lng: lon } : null
    } catch {
      return null
    }
  }

  const handleMapaChange = async (lat: number, lng: number) => {
    setLocation((actual) => {
      const coords = actual?.coords
      return {
        coords: {
          latitude: lat,
          longitude: lng,
          altitude: coords?.altitude ?? null,
          accuracy: 10,
          altitudeAccuracy: coords?.altitudeAccuracy ?? null,
          heading: coords?.heading ?? null,
          speed: coords?.speed ?? null,
        },
        timestamp: Date.now(),
      } as Location.LocationObject
    })
    setRuaManual('')
    setBairroManual('')
    await resolverMorada(lat, lng)
  }

  const handleLocalizacao = async () => {
    const validation = validateAntiPhoneBypass(descricao)
    if (!validation.isValid) {
      Alert.alert('Aviso de Segurança', validation.errorMessage)
      return
    }

    setIsLocating(true)
    setLocation(null)
    setAddressInfo(null)
    setRuaManual('')
    setBairroManual('')

    try {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== 'granted') {
        Alert.alert(
          'Localização necessária',
          'Autoriza a localização para o mestre saber onde estás. Não usamos posições guardadas de outros dias.'
        )
        return
      }

      // Pedir sempre uma posição nova. getLastKnownPositionAsync() pode devolver
      // a localização em cache do dispositivo, usada noutro dia por outra conta.
      const loc = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
          maximumAge: 0,
        } as any),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 12000)),
      ])

      if (!loc?.coords) {
        Alert.alert(
          'Não conseguimos confirmar a tua localização',
          'Liga o GPS, coloca-te num local com sinal e tenta outra vez.'
        )
        return
      }

      const usarLocalizacao = async () => {
        setLocation(loc)
        setStep('localizacao')
        await resolverMorada(loc.coords.latitude, loc.coords.longitude)
      }

      // Só rejeitamos posições guardadas. Um pedido com maximumAge: 0 devolve
      // uma leitura nova mesmo quando a precisão é baixa (computador sem GPS).
      const idade = Date.now() - loc.timestamp
      if (!Number.isFinite(idade) || idade < -5000 || idade > 120000) {
        Alert.alert(
          'Localização antiga',
          'O browser devolveu uma posição guardada. Tenta outra vez — não vamos usar a localização de outro dia.'
        )
        return
      }

      const precisao = loc.coords.accuracy
      if (typeof precisao === 'number' && Number.isFinite(precisao) && precisao > 200) {
        const km = (precisao / 1000).toFixed(1)
        mostrarConfirmacao(
          'Localização aproximada',
          `O teu computador devolveu uma posição com precisão de cerca de ${km} km. O mestre vai orientar-se por esta zona e pela referência que indicares. Queres continuar?`,
          usarLocalizacao,
          { textoConfirmar: 'Usar esta zona' }
        )
        return
      }

      await usarLocalizacao()
    } catch {
      Alert.alert(
        'Não conseguimos confirmar a tua localização',
        'Verifica a permissão do GPS e tenta outra vez.'
      )
    } finally {
      setIsLocating(false)
    }
  }

  const handleEnviar = async () => {
    if (!categoria) return
    const descValidation = validateAntiPhoneBypass(descricao)
    if (!descValidation.isValid) {
      Alert.alert('Aviso de Segurança', descValidation.errorMessage)
      return
    }

    const refValidation = validateAntiPhoneBypass(referencia)
    if (!refValidation.isValid) {
      Alert.alert('Aviso de Segurança', refValidation.errorMessage)
      return
    }

    const coords = location?.coords
    if (!coords) {
      Alert.alert(
        'Localização necessária',
        'Volta ao passo da localização e confirma a tua posição actual antes de enviar.'
      )
      return
    }
    let lat = coords.latitude
    let lng = coords.longitude

    const ruaFinal = ruaManual.trim() || addressInfo?.rua || ''
    const bairroFinal = bairroManual.trim() || addressInfo?.bairro || ''
    const moradaCorrigida = ruaManual.trim() || bairroManual.trim()

    if (moradaCorrigida) {
      setIsResolvingAddress(true)
      const ponto = await geocodificarMorada(ruaFinal, bairroFinal)
      setIsResolvingAddress(false)
      if (ponto) {
        lat = ponto.lat
        lng = ponto.lng
      }
    }

    const moradaEnvio = referencia || (ruaFinal || bairroFinal ? `${ruaFinal}, ${bairroFinal}` : 'Localização indicada pelo cliente')

    router.push({
      pathname: '/pedido/a-procurar',
      params: {
        categoriaId: categoria.id.toString(),
        categoriaNome: categoria.nome,
        descricao,
        urgencia: urgencia || '',
        referencia: moradaEnvio,
        lat: lat.toString(),
        lng: lng.toString(),
      }
    })
  }

  return (
    <View style={styles.container}>
      {/* Cabeçalho com Foto e Nome do Usuário */}
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <TouchableOpacity 
            onPress={() => step === 'categoria' ? router.back() : setStep(step === 'localizacao' ? 'descricao' : 'categoria')} 
            style={styles.backBtn}
            activeOpacity={0.7}
          >
            <Text style={styles.backText}>←</Text>
          </TouchableOpacity>

          <View style={styles.userProfileBadge}>
            <Image
              source={{ uri: profile?.avatar_url || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80' }}
              style={styles.userAvatar}
            />
            <View style={styles.userInfo}>
              <Text style={styles.userName} numberOfLines={1}>
                {profile?.full_name || 'Cliente 1'}
              </Text>
              <Text style={styles.userRole}>
                {profile?.role === 'provider' ? 'Mestre Pro' : '👤 Cliente'}
              </Text>
            </View>
          </View>
        </View>

        <Text style={styles.headerTitle}>Pedir Mestre Agora</Text>
        <View style={styles.stepDots}>
          <View style={[styles.dot, step === 'categoria' && styles.dotActive]} />
          <View style={[styles.dot, step === 'descricao' && styles.dotActive, step === 'localizacao' && styles.dotDone]} />
          <View style={[styles.dot, step === 'localizacao' && styles.dotActive]} />
        </View>
      </View>

      {/* PASSO 1: Escolher Categoria */}
      {step === 'categoria' && (
        <ScrollView contentContainerStyle={styles.categorias}>
          {servicosPreco.length > 0 && (
            <>
              <Text style={styles.sectionLabel}>SERVIÇOS COM PREÇO DE REFERÊNCIA</Text>
              {servicosPreco.map((servico) => (
                <TouchableOpacity
                  key={servico.id}
                  style={styles.catCard}
                  onPress={() => selecionarServico(servico)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.catEmoji}>💰</Text>
                  <View style={styles.catInfo}>
                    <Text style={styles.catNome}>{servico.name}</Text>
                    <Text style={styles.catDesc}>{formatarPrecoServico(servico)}</Text>
                  </View>
                  <Text style={styles.catArrow}>→</Text>
                </TouchableOpacity>
              ))}
              <Text style={styles.hint}>Escolher aqui evita descrições ambiguas: o serviço e o preço já vão no pedido.</Text>
            </>
          )}

          <Text style={styles.sectionLabel}>DE QUE TIPO DE MESTRE PRECISAS?</Text>
          {CATEGORIAS_IMEDIATAS.map(cat => (
            <TouchableOpacity
              key={cat.id}
              style={styles.catCard}
              onPress={() => {
                setCategoria(cat)
                setStep('descricao')
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.catEmoji}>{cat.emoji}</Text>
              <View style={styles.catInfo}>
                <Text style={styles.catNome}>{cat.nome}</Text>
                <Text style={styles.catDesc}>{cat.desc}</Text>
              </View>
              <Text style={styles.catArrow}>→</Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity style={styles.btnOutline} onPress={() => router.push('/pedido/orcamento')}>
            <Text style={styles.btnOutlineText}>Prefiro pedir orçamentos →</Text>
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* PASSO 2: Descrição com Filtro Anti-Telefone */}
      {step === 'descricao' && (
        <ScrollView contentContainerStyle={styles.form}>
          <Text style={styles.label}>Descreve o problema</Text>
          <TextInput
            style={[styles.textarea, bypassError && styles.inputError]}
            placeholder={`Ex: O motor do meu carro não arranca. Bateria em dia.`}
            placeholderTextColor="#9CA3AF"
            multiline
            numberOfLines={4}
            value={descricao}
            onChangeText={handleDescricaoChange}
            maxLength={300}
          />
          <Text style={styles.charCount}>{descricao.length}/300</Text>

          {/* ALERTA ANTI-BYPASS DE TELEFONE */}
          {bypassError && (
            <View style={styles.bypassWarningBox}>
              <Text style={styles.bypassWarningIcon}>⚠️</Text>
              <Text style={styles.bypassWarningText}>{bypassError}</Text>
            </View>
          )}

          <Text style={[styles.label, { marginTop: 16 }]}>Urgência</Text>
          <View style={styles.urgenciaRow}>
            {([
              { key: 'sos' as const, label: '🚨 SOS', sub: 'Agora mesmo', bg: '#DC2626', fg: '#FFFFFF' },
              { key: 'today' as const, label: '⏰ Hoje', sub: 'Nas próximas horas', bg: AMARELO, fg: TINTA },
            ]).map(u => {
              const selecionado = urgencia === u.key
              return (
                <TouchableOpacity
                  key={u.key}
                  onPress={() => setUrgencia(selecionado ? null : u.key)}
                  accessibilityState={{ selected: selecionado }}
                  style={[
                    styles.urgenciaCard,
                    selecionado && [styles.urgenciaCardSelected, { backgroundColor: u.bg, borderColor: u.bg }],
                  ]}
                >
                  <Text style={[styles.urgenciaEmoji, selecionado && { color: u.fg }]}>{u.label}</Text>
                  <Text style={[styles.urgenciaSub, selecionado && { color: u.fg }]}>{u.sub}</Text>
                </TouchableOpacity>
              )
            })}
          </View>

          <TouchableOpacity
            style={[styles.btnPrimary, (!descricao.trim() || !!bypassError) && styles.btnDisabled]}
            disabled={!descricao.trim() || !!bypassError}
            onPress={handleLocalizacao}
          >
            {isLocating ? (
              <ActivityIndicator color="#F5F0E8" />
            ) : (
              <Text style={styles.btnText}>Seguinte: Localização →</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}

      {/* PASSO 3: Localização com Rua / Avenida e Coordenadas */}
      {step === 'localizacao' && location && (
        <ScrollView contentContainerStyle={styles.form}>
          <View style={styles.locationCard}>
            <Text style={styles.locationIcon}>📍</Text>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <Text style={styles.locationBadge}>LOCALIZAÇÃO IDENTIFICADA</Text>
                {isResolvingAddress && <ActivityIndicator size="small" color="#059669" />}
              </View>

              <View style={styles.editableRow}>
                <Text style={styles.editableIcon}>🛣️</Text>
                <TextInput
                  style={styles.editableInput}
                  value={ruaManual || addressInfo?.rua || ''}
                  onChangeText={setRuaManual}
                  placeholder="Rua / Avenida"
                  placeholderTextColor="#9CA3AF"
                />
              </View>

              <View style={styles.editableRow}>
                <Text style={styles.editableIcon}>📍</Text>
                <TextInput
                  style={styles.editableInput}
                  value={bairroManual || addressInfo?.bairro || ''}
                  onChangeText={setBairroManual}
                  placeholder="Bairro / Zona"
                  placeholderTextColor="#9CA3AF"
                />
              </View>

              {(location.coords.accuracy ?? 0) > 200 && (
                <Text style={styles.approxWarning}>
                  ⚠ Morada aproximada: o computador não tem GPS. Corrige a rua e o bairro acima.
                </Text>
              )}

              <View style={styles.locationCoordsRow}>
                <Text style={styles.locationCoords}>
                  {location.coords.latitude.toFixed(5)}, {location.coords.longitude.toFixed(5)}
                </Text>
                <Text style={styles.locationAccuracy}>
                  Precisão: ±{Math.round(location.coords.accuracy ?? 0)} metros
                </Text>
              </View>
            </View>
          </View>

          <Text style={styles.label}>Confirma o ponto no mapa</Text>
          <Text style={styles.hint}>Arrasta o marcador ou clica no mapa para ajustar. A rua é actualizada automaticamente.</Text>
          <View style={styles.mapaWrapper}>
            <MapaSelecao
              lat={location.coords.latitude}
              lng={location.coords.longitude}
              onChange={handleMapaChange}
            />
          </View>

          <Text style={styles.label}>Ponto de referência ou detalhes da rua</Text>
          <TextInput
            style={[styles.input, refBypassError && styles.inputError]}
            placeholder="Ex: Perto do Mercado, portão azul"
            placeholderTextColor="#9CA3AF"
            value={referencia}
            onChangeText={handleReferenciaChange}
          />
          {refBypassError ? (
            <Text style={styles.refErrorText}>⚠️ {refBypassError}</Text>
          ) : (
            <Text style={styles.hint}>
              Em Moçambique o ponto de referência ajuda o mestre a chegar directamente ao portão sem telefonemas.
            </Text>
          )}

          <TouchableOpacity
            style={[styles.btnPrimary, !!refBypassError && styles.btnDisabled]}
            disabled={!!refBypassError}
            onPress={handleEnviar}
          >
            <Text style={styles.btnText}>Procurar Mestre Disponível →</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </View>
  )
}

const TINTA = '#1A1A2E'
const PAPEL = '#F5F0E8'
const AMARELO = '#F2C94C'
const ZINCO = '#6B7280'

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: PAPEL },
  header: { backgroundColor: TINTA, paddingTop: 48, paddingBottom: 20, paddingHorizontal: 20 },
  headerTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  backBtn: { padding: 4 },
  backText: { color: PAPEL, fontSize: 24, fontWeight: '700' },
  
  userProfileBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    gap: 8,
  },
  userAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: AMARELO,
    borderWidth: 1.5,
    borderColor: '#fff',
  },
  userInfo: {
    justifyContent: 'center',
  },
  userName: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
    maxWidth: 120,
  },
  userRole: {
    color: AMARELO,
    fontSize: 10,
    fontWeight: '700',
  },

  headerTitle: { color: PAPEL, fontSize: 20, fontWeight: '900', letterSpacing: -0.5, marginBottom: 12 },
  stepDots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)' },
  dotActive: { backgroundColor: AMARELO, width: 24 },
  dotDone: { backgroundColor: 'rgba(255,255,255,0.5)' },
  sectionLabel: { color: ZINCO, fontSize: 11, fontWeight: '700', letterSpacing: 1.5, marginBottom: 16 },
  categorias: { padding: 20, gap: 10 },
  catCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 8, padding: 16, borderWidth: 2, borderColor: 'transparent' },
  catEmoji: { fontSize: 32, marginRight: 16 },
  catInfo: { flex: 1 },
  catNome: { fontSize: 17, fontWeight: '800', color: TINTA, marginBottom: 2 },
  catDesc: { fontSize: 13, color: ZINCO },
  catArrow: { fontSize: 20, color: ZINCO },
  btnOutline: { marginTop: 16, paddingVertical: 16, borderWidth: 2, borderColor: TINTA, borderRadius: 6, alignItems: 'center' },
  btnOutlineText: { color: TINTA, fontWeight: '700', fontSize: 14 },
  form: { padding: 20, gap: 4 },
  label: { fontSize: 13, fontWeight: '700', color: TINTA, textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 8 },
  textarea: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 2, borderColor: '#E5E7EB', padding: 14, fontSize: 15, color: TINTA, minHeight: 110, textAlignVertical: 'top' },
  input: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 2, borderColor: '#E5E7EB', padding: 14, fontSize: 15, color: TINTA },
  inputError: { borderColor: '#EF4444', backgroundColor: '#FEF2F2' },
  bypassWarningBox: { flexDirection: 'row', gap: 8, backgroundColor: '#FEE2E2', borderWidth: 1.5, borderColor: '#EF4444', borderRadius: 8, padding: 12, marginTop: 8, alignItems: 'flex-start' },
  bypassWarningIcon: { fontSize: 18 },
  bypassWarningText: { flex: 1, color: '#991B1B', fontSize: 12, fontWeight: '700', lineHeight: 17 },
  refErrorText: { color: '#B91C1C', fontSize: 11, fontWeight: 'bold', marginTop: 4, marginBottom: 12 },
  charCount: { fontSize: 11, color: ZINCO, textAlign: 'right', marginTop: 4 },
  hint: { fontSize: 12, color: ZINCO, lineHeight: 18, marginTop: 8, marginBottom: 24 },
  urgenciaRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  urgenciaCard: { flex: 1, backgroundColor: '#fff', borderRadius: 8, padding: 14, alignItems: 'center', borderWidth: 2, borderColor: '#E5E7EB' },
  urgenciaCardSelected: { borderWidth: 2, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 4, elevation: 3 },
  urgenciaEmoji: { fontSize: 20, fontWeight: '800', marginBottom: 4, color: TINTA },
  urgenciaSub: { fontSize: 11, color: ZINCO, textAlign: 'center' },
  btnPrimary: { backgroundColor: TINTA, borderRadius: 6, paddingVertical: 18, alignItems: 'center', borderWidth: 2, borderColor: AMARELO, marginTop: 8 },
  btnDisabled: { opacity: 0.4 },
  btnText: { color: PAPEL, fontWeight: '900', fontSize: 15, textTransform: 'uppercase', letterSpacing: 1 },

  // Card de Localização com Rua e Avenida
  locationCard: { 
    flexDirection: 'row', 
    gap: 14, 
    backgroundColor: '#ECFDF5', 
    borderRadius: 12, 
    padding: 16, 
    borderWidth: 2, 
    borderColor: '#34D399', 
    marginBottom: 20, 
    alignItems: 'flex-start' 
  },
  locationIcon: { fontSize: 28, marginTop: 2 },
  locationBadge: { fontSize: 10, fontWeight: '900', color: '#047857', letterSpacing: 1 },
  locationStreet: { fontSize: 16, fontWeight: '900', color: '#064E3B', marginTop: 2, lineHeight: 22 },
  locationDistrict: { fontSize: 13, fontWeight: '600', color: '#047857', marginTop: 4 },
  editableRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  editableIcon: { fontSize: 16 },
  editableInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '900',
    color: '#064E3B',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
  },
  approxWarning: { fontSize: 12, fontWeight: '700', color: '#B45309', marginTop: 8, lineHeight: 17 },
  mapaWrapper: { height: 220, borderRadius: 12, overflow: 'hidden', marginTop: 8, backgroundColor: '#D4CFB8' },
  locationCoordsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  locationCoords: { fontSize: 11, color: '#059669', fontFamily: 'monospace', fontWeight: '700' },
  locationAccuracy: { fontSize: 11, color: '#059669' },
})
