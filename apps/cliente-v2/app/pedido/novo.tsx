import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput, ActivityIndicator, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { mostrarConfirmacao } from '@/lib/alerts'
import { useState, useEffect, useRef } from 'react'
import { router, useLocalSearchParams } from 'expo-router'
import { formatarPrecoServico as formatarPrecoCatalogo, textoModoExecucao, semDeslocacao } from '@/lib/precoServico'
import * as Location from 'expo-location'
import { useAuthStore } from '@/lib/useAuthStore'
import { validateAntiPhoneBypass } from '@/lib/antiPhoneBypass'
import MapaSelecao from '../../components/MapaSelecao'
import { supabase } from '@/lib/supabase'
import { Avatar, Chip, ScreenHeader } from '@/components/v2'
import { colors, formatMoney, radius, shadows } from '@/lib/theme'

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

// Categorias folha usadas no pedido imediato => categoria raiz do catálogo de avarias.
const RAIZ_POR_CATEGORIA: Record<number, number> = {
  2: 1,   // mecânico -> automóvel
  8: 7,   // pedreiro -> construção
  9: 7,   // carpinteiro -> construção
  10: 7,  // canalizador -> construção
  11: 7,  // electricista -> construção
  12: 7,  // pintor -> construção
  13: 7,  // chaveiro/serralheiro -> construção
  31: 30, // limpeza -> casa e limpeza
  32: 30, // jardinagem -> casa e limpeza
  33: 30, // mudanças -> casa e limpeza
}

type AvariaCatalogo = {
  id: string
  category_id: number
  slug: string
  label: string
  price: number
}

type SugestaoLocal = {
  place_id: number
  display_name: string
  lat: string
  lon: string
  address?: Record<string, string>
}

type TotalInfo = {
  service_amount: number
  travel_amount: number
  total_amount: number
  fault_label: string
  distance_km: number
}

export default function NovoPedidoImediatoScreen() {
  const queryParams = useLocalSearchParams<{ categoria?: string; servico?: string }>()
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
    fulfillment_mode: string | null
    fixed_labor_amount: number | null
    min_labor: number | null
    max_labor: number | null
    duration_min: number | null
    description: string | null
  }
  const [servicosPreco, setServicosPreco] = useState<ServicoCatalogo[]>([])
  const [servicoSel, setServicoSel] = useState<ServicoCatalogo | null>(null)
  const [horas, setHoras] = useState(1)

  const [avarias, setAvarias] = useState<AvariaCatalogo[]>([])
  const [avariaId, setAvariaId] = useState<string | null>(null)
  const [catalogId, setCatalogId] = useState<string | null>(null)
  const [distritos, setDistritos] = useState<{ id: number; name: string }[]>([])
  const [distritoId, setDistritoId] = useState<number | null>(null)
  const [servicoValor, setServicoValor] = useState(0)
  const servicoValorRef = useRef(0)
  const [totalInfo, setTotalInfo] = useState<TotalInfo | null>(null)

  const [pesquisaLocal, setPesquisaLocal] = useState('')
  const [sugestoes, setSugestoes] = useState<SugestaoLocal[]>([])
  const [isSearching, setIsSearching] = useState(false)
  const [fixarCoordenadas, setFixarCoordenadas] = useState(false)

  useEffect(() => {
    servicoValorRef.current = servicoValor
  }, [servicoValor])

  useEffect(() => {
    let vivo = true
    supabase
      .from('service_catalog')
      .select('id, slug, name, category_id, pricing_mode, fulfillment_mode, fixed_labor_amount, min_labor, max_labor, duration_min, description')
      .eq('active', true)
      .not('min_labor', 'is', null)
      .order('category_id')
      .order('name')
      .then(({ data }) => {
        if (vivo && data) setServicosPreco(data as ServicoCatalogo[])
      })
    return () => { vivo = false }
  }, [])

  // Áreas usadas nos preços fixos configurados pelo admin. A localização
  // continua a ser a actual; a área só identifica a regra de preço aplicável.
  useEffect(() => {
    let vivo = true
    supabase
      .from('districts')
      .select('id, name')
      .order('name')
      .then(({ data }) => {
        if (vivo && data) setDistritos(data as { id: number; name: string }[])
      })
    return () => { vivo = false }
  }, [])

  // Lista de avarias da categoria raiz. Se o cliente ainda não escolheu um
  // serviço com preço, ficamos com "Outro" por defeito para o total incluir
  // sempre valor de serviço + deslocação.
  useEffect(() => {
    let vivo = true
    setAvarias([])
    if (!categoria) return

    const raiz = RAIZ_POR_CATEGORIA[categoria.id] || categoria.id
    supabase
      .from('service_faults')
      .select('id, category_id, slug, label, price')
      .eq('category_id', raiz)
      .eq('active', true)
      .order('sort_order')
      .order('label')
      .then(({ data }) => {
        if (!vivo || !data || data.length === 0) return
        const lista = data as AvariaCatalogo[]
        setAvarias(lista)
        if (servicoValorRef.current <= 0) {
          const outro = lista.find((f) => f.slug === 'outro') || lista[0]
          setAvariaId(outro.id)
          setServicoValor(Number(outro.price))
        }
      })

    return () => { vivo = false }
  }, [categoria?.id])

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

  // Serviço do catálogo escolhido na pesquisa: abre já no passo da descrição
  useEffect(() => {
    if (!queryParams.servico) return
    let vivo = true
    supabase
      .from('service_catalog')
      .select('id, slug, name, category_id, pricing_mode, fulfillment_mode, fixed_labor_amount, min_labor, max_labor, duration_min, description')
      .eq('id', queryParams.servico)
      .eq('active', true)
      .maybeSingle()
      .then(({ data }) => {
        if (vivo && data) selecionarServico(data as ServicoCatalogo)
      })
    return () => { vivo = false }
  }, [queryParams.servico])

  const formatarPrecoServico = (servico: ServicoCatalogo) => formatarPrecoCatalogo(servico)

  const selecionarServico = (servico: ServicoCatalogo) => {
    const preco = formatarPrecoServico(servico)
    const valor = Number(servico.fixed_labor_amount ?? servico.min_labor ?? 0)
    setServicoValor(valor)
    servicoValorRef.current = valor
    setAvariaId(null)
    setCatalogId(servico.id)
    setServicoSel(servico)
    setHoras(1)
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

  const selecionarAvaria = (avaria: AvariaCatalogo) => {
    setAvariaId(avaria.id)
    setCatalogId(null)
    setServicoSel(null)
    setServicoValor(Number(avaria.price))
    servicoValorRef.current = Number(avaria.price)
    setDescricao(avaria.label.replace(/[0-9]/g, '').trim())
    setBypassError(null)
  }

  const selecionarCategoriaManual = (cat: typeof CATEGORIAS_IMEDIATAS[0]) => {
    setAvariaId(null)
    setCatalogId(null)
    setServicoSel(null)
    setServicoValor(0)
    servicoValorRef.current = 0
    setDescricao('')
    setBypassError(null)
    setCategoria(cat)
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

  const aplicarPonto = async (
    lat: number,
    lng: number,
    endereco?: { rua?: string; bairro?: string; completo?: string }
  ) => {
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
    setFixarCoordenadas(true)

    if (endereco?.rua || endereco?.bairro) {
      const rua = endereco.rua || ''
      const bairro = endereco.bairro || ''
      setRuaManual(rua)
      setBairroManual(bairro)
      setAddressInfo({
        rua,
        bairro,
        cidade: bairro || 'Maputo',
        completo: endereco.completo || `${rua}, ${bairro}`,
      })
    } else {
      setRuaManual('')
      setBairroManual('')
      await resolverMorada(lat, lng)
    }
  }

  const handleMapaChange = async (lat: number, lng: number) => {
    await aplicarPonto(lat, lng)
  }

  // Pesquisa por texto enquanto o utilizador digita. As sugestões vêm do
  // Nominatim em Moçambique; tocar numa delas centra o mapa e preenche rua/bairro.
  useEffect(() => {
    if (step !== 'localizacao' || pesquisaLocal.trim().length < 3) {
      setSugestoes([])
      return
    }

    let ativo = true
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setIsSearching(true)
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=mz&addressdetails=1&q=${encodeURIComponent(pesquisaLocal.trim())}`
        const response = await fetch(url, {
          headers: { 'User-Agent': 'BueDeMestres-App/1.0' },
          signal: controller.signal,
        })
        if (!response.ok) throw new Error('pesquisa indisponível')
        const dados = await response.json()
        if (ativo) setSugestoes(Array.isArray(dados) ? dados as SugestaoLocal[] : [])
      } catch {
        if (ativo) setSugestoes([])
      } finally {
        if (ativo) setIsSearching(false)
      }
    }, 350)

    return () => {
      ativo = false
      clearTimeout(timer)
      controller.abort()
    }
  }, [pesquisaLocal, step])

  const selecionarSugestao = async (sugestao: SugestaoLocal) => {
    const lat = Number(sugestao.lat)
    const lng = Number(sugestao.lon)
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return

    const endereco = sugestao.address || {}
    const rua = endereco.road || endereco.street || endereco.pedestrian || endereco.footway || ''
    const bairro = endereco.suburb || endereco.neighbourhood || endereco.residential || endereco.quarter || endereco.city || endereco.town || ''

    setPesquisaLocal(sugestao.display_name)
    setSugestoes([])
    await aplicarPonto(lat, lng, {
      rua,
      bairro,
      completo: sugestao.display_name,
    })
  }

  // Total estimado com a mesma regra de deslocação usada no pedido/proposta.
  useEffect(() => {
    if (!categoria || !location) {
      setTotalInfo(null)
      return
    }

    let vivo = true
    const raiz = RAIZ_POR_CATEGORIA[categoria.id] || categoria.id
    supabase
      .rpc('estimate_service_total', {
        p_lat: location.coords.latitude,
        p_lng: location.coords.longitude,
        p_category_id: raiz,
        p_fault_id: avariaId,
        p_district_id: distritoId,
        p_catalog: catalogId,
        p_hours: horas,
        p_urgency: urgencia,
      })
      .then(({ data }) => {
        if (!vivo || !data) return
        // O servidor calcula serviço (× horas, × urgência escolhida) e deslocação.
        setTotalInfo(data as TotalInfo)
      })

    return () => { vivo = false }
  }, [categoria?.id, location?.coords.latitude, location?.coords.longitude, avariaId, catalogId, distritoId, horas, urgencia])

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
        setFixarCoordenadas(true)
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
    // Se o ponto veio do mapa, da pesquisa ou do GPS, mantemos essas coordenadas.
    // Só geocodificamos de novo quando o cliente escreveu a rua/bairro à mão.
    const moradaCorrigida = !fixarCoordenadas && (ruaManual.trim() || bairroManual.trim())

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
        faultId: avariaId || '',
        catalogId: catalogId || '',
        distritoId: distritoId ? String(distritoId) : '',
        servicoValor: String(servicoValor || 0),
        horas: String(horas),
        urgenciaEscolhida: urgencia ? '1' : '0',
        categoriaRootId: String(RAIZ_POR_CATEGORIA[categoria.id] || categoria.id),
      }
    })
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <View style={styles.header}>
        <ScreenHeader
          title="Pedir mestre agora"
          subtitle={
            step === 'categoria'
              ? 'Passo 1 de 3 · tipo de serviço'
              : step === 'descricao'
              ? 'Passo 2 de 3 · o que se passa'
              : 'Passo 3 de 3 · onde estás'
          }
          onBack={() => step === 'categoria' ? (router.canGoBack() ? router.back() : router.replace('/')) : setStep(step === 'localizacao' ? 'descricao' : 'categoria')}
          right={<Avatar uri={profile?.avatar_url} name={profile?.full_name} size={42} />}
        />
        <View style={styles.stepDots}>
          <View style={[styles.dot, step === 'categoria' && styles.dotActive, step !== 'categoria' && styles.dotDone]} />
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
                  <View style={styles.catIcon}><Text style={styles.catEmoji}>💰</Text></View>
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
              onPress={() => selecionarCategoriaManual(cat)}
              activeOpacity={0.8}
            >
              <View style={styles.catIcon}><Text style={styles.catEmoji}>{cat.emoji}</Text></View>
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
          {avarias.length > 0 && (
            <>
              <Text style={styles.label}>Avaria / serviço ({categoria?.nome})</Text>
              <View style={styles.avariasLista}>
                {avarias.map((avaria) => {
                  const selecionada = avariaId === avaria.id
                  return (
                    <TouchableOpacity
                      key={avaria.id}
                      onPress={() => selecionarAvaria(avaria)}
                      accessibilityState={{ selected: selecionada }}
                      style={[styles.avariaCard, selecionada && styles.avariaCardSelected]}
                    >
                      <Text style={[styles.avariaLabel, selecionada && styles.avariaLabelSelected]}>
                        {avaria.label}
                      </Text>
                      <Text style={[styles.avariaPreco, selecionada && styles.avariaPrecoSelected]}>
                        MT {Number(avaria.price).toLocaleString('pt-MZ')}
                      </Text>
                    </TouchableOpacity>
                  )
                })}
              </View>
              <Text style={styles.hint}>
                Escolhe a avaria ou “Outro”. O preço do serviço fica aqui; a deslocação é somada no total.
              </Text>
            </>
          )}

          {distritos.length > 0 && (
            <>
              <Text style={[styles.label, { marginTop: 14 }]}>Área para o preço</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }} contentContainerStyle={{ gap: 8 }}>
                <Chip label="Preço geral" active={distritoId === null} onPress={() => setDistritoId(null)} />
                {distritos.map((d) => (
                  <Chip key={d.id} label={d.name} active={distritoId === d.id} onPress={() => setDistritoId(d.id)} />
                ))}
              </ScrollView>
              <Text style={styles.hint}>
                Confirma a área onde estás para aplicar o preço fixo definido pelo administrador. A tua localização actual continua a ser usada para a deslocação.
              </Text>
            </>
          )}

          <Text style={[styles.label, { marginTop: 12 }]}>Descreve o problema</Text>
          <TextInput
            style={[styles.textarea, bypassError && styles.inputError]}
            placeholder={`Ex: O motor do meu carro não arranca. Bateria em dia.`}
            placeholderTextColor={colors.muted}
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

          {servicoSel?.pricing_mode === 'hourly' && (
            <View style={{ marginTop: 16 }}>
              <Text style={styles.label}>Quantas horas?</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, marginTop: 6 }}>
                <TouchableOpacity
                  style={[styles.urgenciaCard, { flex: 0, paddingHorizontal: 18 }]}
                  onPress={() => setHoras(h => Math.max(1, h - 1))}
                  accessibilityLabel="Menos uma hora"
                >
                  <Text style={styles.urgenciaEmoji}>−</Text>
                </TouchableOpacity>
                <Text style={[styles.label, { fontSize: 18 }]}>{horas} {horas === 1 ? 'hora' : 'horas'}</Text>
                <TouchableOpacity
                  style={[styles.urgenciaCard, { flex: 0, paddingHorizontal: 18 }]}
                  onPress={() => setHoras(h => Math.min(12, h + 1))}
                  accessibilityLabel="Mais uma hora"
                >
                  <Text style={styles.urgenciaEmoji}>+</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {textoModoExecucao(servicoSel?.fulfillment_mode) && (
            <Text style={[styles.hint, { marginTop: 12 }]}>{textoModoExecucao(servicoSel?.fulfillment_mode)}</Text>
          )}

          <Text style={[styles.label, { marginTop: 16 }]}>Urgência</Text>
          <Text style={styles.hint}>Opcional. Sem escolha, o pedido é normal e não tem sobretaxa.</Text>
          <View style={styles.urgenciaRow}>
            {([
              { key: 'sos' as const, label: '🚨 SOS', sub: 'Agora mesmo', bg: colors.red, fg: colors.white },
              { key: 'today' as const, label: '⏰ Hoje', sub: 'Nas próximas horas', bg: colors.yellow, fg: colors.navy },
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
              <ActivityIndicator color={colors.navy} />
            ) : (
              <Text style={styles.btnText}>Seguinte: localização</Text>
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
                {isResolvingAddress && <ActivityIndicator size="small" color={colors.green} />}
              </View>

              <View style={styles.editableRow}>
                <Text style={styles.editableIcon}>🛣️</Text>
                <TextInput
                  style={styles.editableInput}
                  value={ruaManual || addressInfo?.rua || ''}
                  onChangeText={(texto) => {
                    setRuaManual(texto)
                    setFixarCoordenadas(false)
                  }}
                  placeholder="Rua / Avenida"
                  placeholderTextColor={colors.muted}
                />
              </View>

              <View style={styles.editableRow}>
                <Text style={styles.editableIcon}>📍</Text>
                <TextInput
                  style={styles.editableInput}
                  value={bairroManual || addressInfo?.bairro || ''}
                  onChangeText={(texto) => {
                    setBairroManual(texto)
                    setFixarCoordenadas(false)
                  }}
                  placeholder="Bairro / Zona"
                  placeholderTextColor={colors.muted}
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

          <Text style={[styles.label, { marginTop: 12 }]}>Procurar local pelo nome</Text>
          <View style={styles.pesquisaRow}>
            <TextInput
              style={styles.pesquisaInput}
              placeholder="Ex: Rua 3.281, Bairro, Maputo"
              placeholderTextColor={colors.muted}
              value={pesquisaLocal}
              onChangeText={setPesquisaLocal}
            />
            {isSearching && <ActivityIndicator size="small" color={colors.green} />}
          </View>
          {sugestoes.length > 0 && (
            <View style={styles.sugestoesBox}>
              {sugestoes.map((sugestao) => (
                <TouchableOpacity
                  key={sugestao.place_id}
                  style={styles.sugestaoRow}
                  onPress={() => selecionarSugestao(sugestao)}
                >
                  <Text style={styles.sugestaoIcon}>📍</Text>
                  <Text style={styles.sugestaoText} numberOfLines={2}>
                    {sugestao.display_name}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
          <Text style={styles.hint}>
            Ao escolher uma sugestão, o mapa centra-se no local e a rua/bairro são preenchidos.
          </Text>

          <Text style={[styles.label, { marginTop: 12 }]}>Confirma o ponto no mapa</Text>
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
            placeholderTextColor={colors.muted}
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

          {totalInfo && (
            <View style={styles.totalCard}>
              <Text style={styles.totalTitle}>VALOR PREVISTO</Text>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Serviço · {totalInfo.fault_label}</Text>
                <Text style={styles.totalValue}>{formatMoney(totalInfo.service_amount)}</Text>
              </View>
              {!semDeslocacao(servicoSel?.fulfillment_mode) && (
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Deslocação ({Number(totalInfo.distance_km || 0).toFixed(1)} km)</Text>
                  <Text style={styles.totalValue}>{formatMoney(totalInfo.travel_amount)}</Text>
                </View>
              )}
              <View style={[styles.totalRow, styles.totalFinalRow]}>
                <Text style={styles.totalFinalLabel}>Total</Text>
                <Text style={styles.totalFinalValue}>{formatMoney(totalInfo.total_amount)}</Text>
              </View>
            </View>
          )}

          <TouchableOpacity
            style={[styles.btnPrimary, !!refBypassError && styles.btnDisabled]}
            disabled={!!refBypassError}
            onPress={handleEnviar}
          >
            <Text style={styles.btnText}>Procurar mestre disponível</Text>
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.paper },
  header: { paddingHorizontal: 18, paddingTop: 18, paddingBottom: 4 },
  stepDots: { flexDirection: 'row', gap: 6, marginTop: -6, marginBottom: 6 },
  dot: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.line },
  dotActive: { backgroundColor: colors.yellow },
  dotDone: { backgroundColor: colors.blue },
  sectionLabel: { color: colors.muted, fontSize: 10, fontWeight: '900', letterSpacing: 1, marginTop: 6, marginBottom: 4 },
  categorias: { padding: 18, paddingBottom: 32, gap: 9 },
  catCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  catIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  catEmoji: { fontSize: 21 },
  catInfo: { flex: 1 },
  catNome: { fontSize: 14, fontWeight: '900', color: colors.ink, marginBottom: 2 },
  catDesc: { fontSize: 11, color: colors.muted, lineHeight: 15 },
  catArrow: { fontSize: 15, color: colors.muted, fontWeight: '800' },
  btnOutline: {
    marginTop: 10,
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnOutlineText: { color: colors.blue, fontWeight: '900', fontSize: 14 },
  form: { padding: 18, paddingBottom: 32, gap: 4 },
  label: { fontSize: 13, fontWeight: '900', color: colors.ink, marginBottom: 8 },
  textarea: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    fontSize: 14,
    color: colors.ink,
    minHeight: 110,
    textAlignVertical: 'top',
  },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 14,
    fontSize: 14,
    color: colors.ink,
  },
  inputError: { borderColor: colors.red, backgroundColor: colors.redSoft },
  bypassWarningBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    marginTop: 8,
    borderRadius: radius.md,
    backgroundColor: colors.redSoft,
    alignItems: 'flex-start',
  },
  bypassWarningIcon: { fontSize: 16 },
  bypassWarningText: { flex: 1, color: colors.red, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  refErrorText: { color: colors.red, fontSize: 11, fontWeight: '800', marginTop: 4, marginBottom: 12 },
  charCount: { fontSize: 11, color: colors.muted, textAlign: 'right', marginTop: 4 },
  hint: { fontSize: 11, color: colors.muted, lineHeight: 16, marginTop: 6, marginBottom: 16 },
  urgenciaRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  urgenciaCard: {
    flex: 1,
    padding: 14,
    alignItems: 'center',
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  urgenciaCardSelected: { ...shadows.card },
  urgenciaEmoji: { fontSize: 16, fontWeight: '900', marginBottom: 3, color: colors.ink },
  urgenciaSub: { fontSize: 11, color: colors.muted, textAlign: 'center' },
  btnPrimary: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  btnDisabled: { opacity: 0.45 },
  btnText: { color: colors.navy, fontWeight: '900', fontSize: 15 },

  // Cartão de localização (rua e bairro editáveis)
  locationCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    marginBottom: 14,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'flex-start',
    ...shadows.card,
  },
  locationIcon: {
    fontSize: 20,
    width: 40,
    height: 40,
    lineHeight: 40,
    textAlign: 'center',
    borderRadius: 12,
    backgroundColor: colors.greenSoft,
    overflow: 'hidden',
  },
  locationBadge: { fontSize: 10, fontWeight: '900', color: colors.green, letterSpacing: 0.8 },
  editableRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  editableIcon: { fontSize: 15 },
  editableInput: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.sm,
    backgroundColor: colors.paper,
  },
  approxWarning: { fontSize: 12, fontWeight: '700', color: '#8A5A00', marginTop: 8, lineHeight: 17 },
  mapaWrapper: {
    height: 220,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginTop: 4,
    marginBottom: 14,
    backgroundColor: colors.soft,
    borderWidth: 1,
    borderColor: colors.line,
  },
  locationCoordsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, flexWrap: 'wrap' },
  locationCoords: { fontSize: 11, color: colors.muted, fontFamily: 'monospace', fontWeight: '700' },
  locationAccuracy: { fontSize: 11, color: colors.muted },

  // Lista de avarias/preços
  avariasLista: { gap: 8, marginBottom: 4 },
  avariaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  avariaCardSelected: { borderColor: colors.blue, backgroundColor: '#F8FAFF' },
  avariaLabel: { flex: 1, fontSize: 13, fontWeight: '700', color: colors.ink },
  avariaLabelSelected: { color: colors.blue, fontWeight: '900' },
  avariaPreco: { fontSize: 12, fontWeight: '900', color: colors.green },
  avariaPrecoSelected: { color: colors.blue },

  // Pesquisa de local por texto
  pesquisaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pesquisaInput: { flex: 1, paddingVertical: 12, fontSize: 14, color: colors.ink },
  sugestoesBox: {
    marginTop: 6,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  sugestaoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  sugestaoIcon: { fontSize: 14 },
  sugestaoText: { flex: 1, fontSize: 13, color: colors.ink, lineHeight: 18 },

  // Total serviço + deslocação
  totalCard: {
    padding: 16,
    marginTop: 4,
    marginBottom: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  totalTitle: { fontSize: 10, fontWeight: '900', letterSpacing: 1, color: colors.muted, marginBottom: 8 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 6 },
  totalLabel: { flex: 1, fontSize: 12, color: colors.muted },
  totalValue: { fontSize: 12, fontWeight: '800', color: colors.ink },
  totalFinalRow: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, marginTop: 2, marginBottom: 0 },
  totalFinalLabel: { fontSize: 14, fontWeight: '900', color: colors.ink },
  totalFinalValue: { fontSize: 15, fontWeight: '900', color: colors.green },
})
