import { View, Text, StyleSheet, TouchableOpacity, ScrollView, TextInput, ActivityIndicator, Image } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { mostrarConfirmacao } from '@/lib/alerts'
import { useState, useEffect, useRef } from 'react'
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
    fixed_labor_amount: number | null
    min_labor: number | null
    max_labor: number | null
    duration_min: number | null
    description: string | null
  }
  const [servicosPreco, setServicosPreco] = useState<ServicoCatalogo[]>([])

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
      .select('id, slug, name, category_id, pricing_mode, fixed_labor_amount, min_labor, max_labor, duration_min, description')
      .eq('id', queryParams.servico)
      .eq('active', true)
      .maybeSingle()
      .then(({ data }) => {
        if (vivo && data) selecionarServico(data as ServicoCatalogo)
      })
    return () => { vivo = false }
  }, [queryParams.servico])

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
    const valor = Number(servico.fixed_labor_amount ?? servico.min_labor ?? 0)
    setServicoValor(valor)
    servicoValorRef.current = valor
    setAvariaId(null)
    setCatalogId(servico.id)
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
    setServicoValor(Number(avaria.price))
    servicoValorRef.current = Number(avaria.price)
    setDescricao(avaria.label.replace(/[0-9]/g, '').trim())
    setBypassError(null)
  }

  const selecionarCategoriaManual = (cat: typeof CATEGORIAS_IMEDIATAS[0]) => {
    setAvariaId(null)
    setCatalogId(null)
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
        p_catalog_id: catalogId,
      })
      .then(({ data }) => {
        if (!vivo || !data) return
        const base = data as TotalInfo
        const servico = Number(servicoValor) || Number(base.service_amount) || 0
        setTotalInfo({
          ...base,
          service_amount: servico,
          total_amount: servico + Number(base.travel_amount || 0),
        })
      })

    return () => { vivo = false }
  }, [categoria?.id, location?.coords.latitude, location?.coords.longitude, avariaId, catalogId, distritoId, servicoValor])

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
        categoriaRootId: String(RAIZ_POR_CATEGORIA[categoria.id] || categoria.id),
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
              onPress={() => selecionarCategoriaManual(cat)}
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
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 4 }}>
                <TouchableOpacity
                  onPress={() => setDistritoId(null)}
                  style={{
                    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, marginRight: 8,
                    borderWidth: 1, borderColor: distritoId === null ? AMARELO : '#D1D5DB',
                    backgroundColor: distritoId === null ? AMARELO : '#FFFFFF',
                  }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '700', color: TINTA }}>Preço geral</Text>
                </TouchableOpacity>
                {distritos.map((d) => (
                  <TouchableOpacity
                    key={d.id}
                    onPress={() => setDistritoId(d.id)}
                    style={{
                      paddingHorizontal: 12, paddingVertical: 8, borderRadius: 18, marginRight: 8,
                      borderWidth: 1, borderColor: distritoId === d.id ? AMARELO : '#D1D5DB',
                      backgroundColor: distritoId === d.id ? AMARELO : '#FFFFFF',
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: TINTA }}>{d.name}</Text>
                  </TouchableOpacity>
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
                  onChangeText={(texto) => {
                    setRuaManual(texto)
                    setFixarCoordenadas(false)
                  }}
                  placeholder="Rua / Avenida"
                  placeholderTextColor="#9CA3AF"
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

          <Text style={[styles.label, { marginTop: 12 }]}>Procurar local pelo nome</Text>
          <View style={styles.pesquisaRow}>
            <TextInput
              style={styles.pesquisaInput}
              placeholder="Ex: Rua 3.281, Bairro, Maputo"
              placeholderTextColor="#9CA3AF"
              value={pesquisaLocal}
              onChangeText={setPesquisaLocal}
            />
            {isSearching && <ActivityIndicator size="small" color="#059669" />}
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

          {totalInfo && (
            <View style={styles.totalCard}>
              <Text style={styles.totalTitle}>VALOR PREVISTO</Text>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Serviço · {totalInfo.fault_label}</Text>
                <Text style={styles.totalValue}>MT {Number(totalInfo.service_amount).toLocaleString('pt-MZ')}</Text>
              </View>
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Deslocação ({Number(totalInfo.distance_km || 0).toFixed(1)} km)</Text>
                <Text style={styles.totalValue}>MT {Number(totalInfo.travel_amount).toLocaleString('pt-MZ')}</Text>
              </View>
              <View style={[styles.totalRow, styles.totalFinalRow]}>
                <Text style={styles.totalFinalLabel}>Total</Text>
                <Text style={styles.totalFinalValue}>MT {Number(totalInfo.total_amount).toLocaleString('pt-MZ')}</Text>
              </View>
            </View>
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

  // Lista de avarias/preços
  avariasLista: { gap: 8, marginBottom: 4 },
  avariaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: '#fff',
    borderRadius: 8,
    padding: 12,
    borderWidth: 2,
    borderColor: '#E5E7EB',
  },
  avariaCardSelected: { borderColor: '#059669', backgroundColor: '#ECFDF5' },
  avariaLabel: { flex: 1, fontSize: 14, fontWeight: '700', color: TINTA },
  avariaLabelSelected: { color: '#064E3B' },
  avariaPreco: { fontSize: 13, fontWeight: '800', color: '#059669' },
  avariaPrecoSelected: { color: '#064E3B' },

  // Pesquisa de local por texto
  pesquisaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', borderRadius: 8, borderWidth: 2, borderColor: '#E5E7EB', paddingHorizontal: 12 },
  pesquisaInput: { flex: 1, paddingVertical: 12, fontSize: 15, color: TINTA },
  sugestoesBox: { backgroundColor: '#fff', borderRadius: 8, borderWidth: 1, borderColor: '#E5E7EB', marginTop: 6, overflow: 'hidden' },
  sugestaoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, borderBottomWidth: 1, borderBottomColor: '#F3F4F6' },
  sugestaoIcon: { fontSize: 14 },
  sugestaoText: { flex: 1, fontSize: 13, color: TINTA, lineHeight: 18 },

  // Total serviço + deslocação
  totalCard: { backgroundColor: '#fff', borderRadius: 10, borderWidth: 2, borderColor: AMARELO, padding: 14, marginTop: 8, marginBottom: 12 },
  totalTitle: { fontSize: 10, fontWeight: '900', letterSpacing: 1.2, color: ZINCO, marginBottom: 8 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginBottom: 6 },
  totalLabel: { flex: 1, fontSize: 12, color: ZINCO },
  totalValue: { fontSize: 12, fontWeight: '800', color: TINTA },
  totalFinalRow: { borderTopWidth: 1, borderTopColor: '#E5E7EB', paddingTop: 8, marginTop: 2, marginBottom: 0 },
  totalFinalLabel: { fontSize: 14, fontWeight: '900', color: TINTA },
  totalFinalValue: { fontSize: 15, fontWeight: '900', color: '#047857' },
})
