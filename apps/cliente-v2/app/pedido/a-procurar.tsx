import { View, Text, StyleSheet, TouchableOpacity, Animated, Image, ScrollView, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/useAuthStore'
import { mostrarAlerta } from '@/lib/alerts'

const RONDAS = [
  { ronda: 1, raioKm: 5, label: 'A procurar a 5 km...' },
  { ronda: 2, raioKm: 10, label: 'A alargar para 10 km...' },
  { ronda: 3, raioKm: 20, label: 'A alargar para 20 km...' },
]

export default function AProcurarMestreScreen() {
  const params = useLocalSearchParams<{
    requestId?: string
    categoriaId: string
    categoriaNome: string
    descricao: string
    urgencia?: string
    referencia: string
    lat: string
    lng: string
    faultId?: string
    catalogId?: string
    distritoId?: string
    servicoValor?: string
    categoriaRootId?: string
  }>()

  type TotalInfo = {
    service_amount: number
    travel_amount: number
    total_amount: number
    fault_label: string
  }

  const user = useAuthStore((s) => s.user)
  const initialized = useAuthStore((s) => s.initialized)
  const profile = useAuthStore((s) => s.profile)
  const loadProfile = useAuthStore((s) => s.loadProfile)

  useEffect(() => {
    if (!profile) loadProfile()
  }, [profile])
  const [rondaAtual, setRondaAtual] = useState(0)
  const [esgotado, setEsgotado] = useState(false)
  const [aceite, setAceite] = useState(false)
  const [temProposta, setTemProposta] = useState(false)
  const [expirado, setExpirado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  const [requestId, setRequestId] = useState<string | null>(params.requestId || null)
  const [totalInfo, setTotalInfo] = useState<TotalInfo | null>(null)
  const aceiteRef = useRef(false)
  const navegouRef = useRef(false)
  const mestreNomeRef = useRef('Mestre')
  const [onlineCount, setOnlineCount] = useState<number | null>(null)
  const [mestreDados, setMestreDados] = useState<{ nome: string; telefone: string; nota: string }>({
    nome: 'Mestre Profissional',
    telefone: '',
    nota: '4.9'
  })
  const pulseAnim = useRef(new Animated.Value(1)).current

  // Animação de pulso
  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.15, duration: 800, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
      ])
    )
    pulse.start()
    return () => pulse.stop()
  }, [])

  // Verificar mestres online da categoria na zona
  useEffect(() => {
    async function checkOnline() {
      const catId = parseInt(params.categoriaId || '2')
      const { data } = await supabase
        .from('provider_presence')
        .select('provider_id')
        .eq('is_online', true)
        .contains('categories', [catId])
      
      if (data) {
        setOnlineCount(data.length)
      }
    }
    checkOnline()
  }, [params.categoriaId])

  // Criar o pedido no Supabase (só depois da sessão estar restaurada)
  useEffect(() => {
    if (!initialized) return;

    // Retomar um pedido já existente (ex.: abrir em "Os Meus Pedidos" para
    // cancelar) em vez de tentar criar outro — senão o limite anti-abuso
    // bloqueia e o cliente fica sem forma de cancelar o pedido antigo.
    if (params.requestId) {
      setRequestId(params.requestId);
      supabase.rpc('compute_service_total', { p_request: params.requestId })
        .then(({ data }) => { if (data) setTotalInfo(data as TotalInfo) })
      return;
    }

    let cancelado = false;

    async function criarPedido() {
      // Usar utilizador real autenticado da sessão
      const realUserId = user?.id || '';
      const realUserName = user?.user_metadata?.full_name || user?.email?.split('@')[0] || 'Cliente Registado';
      const lat = Number(params.lat);
      const lng = Number(params.lng);

      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        mostrarAlerta(
          'Localização necessária',
          'Não conseguimos confirmar a tua localização actual. Volta e tenta novamente.',
          () => router.replace('/pedido/novo')
        );
        return;
      }

      if (!realUserId) {
        mostrarAlerta(
          'Sessão necessária',
          'Precisas de entrar na tua conta para criar um pedido.',
          () => router.replace('/entrar')
        );
        return;
      }

      // 1. Garantir que o perfil existe
      await supabase.from('profiles').upsert({
        id: realUserId,
        full_name: realUserName,
        role: 'client'
      }, { onConflict: 'id' });

      // 1b. Verificar limite de pedidos activos / cooldown (anti-abuso)
      const { data: podeAbrir } = await supabase.rpc('client_can_open_request', { p_client: realUserId });
      if (podeAbrir === false) {
        const { data: cooldown } = await supabase.rpc('profile_on_cooldown', { p_profile: realUserId });
        if (!cancelado) {
          setErro(
            cooldown
              ? 'Estiveste inactivo em demasiadas negociações. Aguarda alguns minutos antes de abrir um novo pedido.'
              : 'Já tens pedidos à procura de mestre. Conclui ou cancela um deles antes de abrir outro.'
          );
        }
        return;
      }

      // 2. Criar o pedido associado ao cliente real com a categoria certa
      const catMap: Record<number, string> = {
        2: 'Mecânico',
        11: 'Electricista',
        10: 'Canalizador',
        8: 'Pedreiro',
        13: 'Chaveiro / Serralheiro',
        31: 'Limpeza'
      };
      const catId = parseInt(params.categoriaId || '2');
      const nomeCategoria = (params.categoriaNome && params.categoriaNome !== 'undefined' && params.categoriaNome.trim() !== '')
        ? params.categoriaNome
        : (catMap[catId] || 'Mestre Profissional');

      const { data, error } = await supabase
        .from('service_requests')
        .insert({
          client_id: realUserId,
          title: `Pedido urgente: ${nomeCategoria}`,
          category_id: catId,
          description: params.descricao || 'Pedido urgente de assistência',
          location_note: params.referencia || '',
          mode: 'on_demand',
          urgency: params.urgencia === 'sos' || params.urgencia === 'today' ? params.urgencia : 'today',
          location: `POINT(${lng} ${lat})`,
          search_radius_m: 5000,
          fault_id: params.faultId && String(params.faultId).trim() !== '' ? String(params.faultId) : null,
          district_id: Number(params.distritoId) > 0 ? Number(params.distritoId) : null,
          service_amount: Number(params.servicoValor) > 0 ? Number(params.servicoValor) : 0,
        })
        .select()
        .single();

      if (cancelado) return;

      if (error) {
        console.error('Insert Error:', error);
        setErro(
          String(error.message).includes('client_rate_limited')
            ? 'Já tens pedidos à procura de mestre. Conclui ou cancela um deles antes de abrir outro.'
            : error.message || 'Não foi possível criar o pedido.'
        );
        return;
      }

      setRequestId(data.id);

      // Total obrigatório: serviço + deslocação, calculado no servidor com a
      // mesma regra usada na proposta do mestre.
      try {
        const { data: total } = await supabase.rpc('compute_service_total', { p_request: data.id })
        if (total) setTotalInfo(total as TotalInfo)
      } catch (err) {
        console.warn('Erro ao calcular total do pedido:', err)
      }
    }

    criarPedido();

    return () => {
      cancelado = true;
    };
  }, [initialized, user?.id, params.requestId]);

  // Escutar ofertas aceites e progressão de rondas (Polling activo + Realtime)
  useEffect(() => {
    if (!requestId) return;

    let timer: NodeJS.Timeout;
    let pollTimer: NodeJS.Timeout;

    // Não parar o polling aqui: o orçamento pode chegar depois da aceitação e
    // não podemos depender apenas do Realtime (que falha com a app em segundo
    // plano ou com a rede instável). Sem polling o cliente ficava preso em
    // "A aguardar o orçamento..." para sempre.
    const tratarAceitacao = async (targetProviderId: string | null, status: string) => {
      if (!aceiteRef.current) {
        let mNome = 'Mestre';
        let mTel = '+258 84 999 9999';
        let mNota = '5.0';

        if (targetProviderId) {
          try {
            const { data: prov } = await supabase
              .from('provider_profiles')
              .select('business_name, rating_avg, profiles:profile_id(full_name, phone)')
              .eq('profile_id', targetProviderId)
              .maybeSingle();

            if (prov) {
              mNome = prov.business_name || (prov.profiles as any)?.full_name || mNome;
              mTel = (prov.profiles as any)?.phone || mTel;
              if (prov.rating_avg) mNota = Number(prov.rating_avg).toFixed(1);
            }
          } catch (err) {
            console.warn('Erro ao carregar dados do mestre:', err);
          }
        }

        setMestreDados({ nome: mNome, telefone: mTel, nota: mNota });
        mestreNomeRef.current = mNome;
      }

      setTemProposta(status === 'price_proposed');
      aceiteRef.current = true;
      setAceite(true);
    };

    const abrirOrcamento = (jobId?: string) => {
      if (navegouRef.current) return;
      navegouRef.current = true;
      router.replace({
        pathname: '/pedido/proposta-preco',
        params: {
          jobId: jobId || requestId,
          mestreNome: mestreNomeRef.current,
          categoriaEmoji: '🔧'
        }
      });
    };

    const tratarEstado = async (req: { status: string; target_provider_id: string | null }) => {
      if (req.status === 'price_proposed') {
        setEsgotado(false);
        await tratarAceitacao(req.target_provider_id, req.status);
        abrirOrcamento();
        return;
      }

      if (req.status === 'accepted') {
        setEsgotado(false);
        await tratarAceitacao(req.target_provider_id, req.status);
        return;
      }

      // O turno expirou e o pedido voltou ao pool: não deixar o spinner eterno.
      if (aceiteRef.current && (req.status === 'open' || req.status === 'cancelled' || req.status === 'expired')) {
        aceiteRef.current = false;
        setAceite(false);
        setExpirado(true);
      }
    };

    // 1. Polling contínuo a cada 2 segundos (garante detecção imediata mesmo com aba em background)
    const verificarEstadoPedido = async () => {
      try {
        const { data: req } = await supabase
          .from('service_requests')
          .select('id, status, target_provider_id')
          .eq('id', requestId)
          .maybeSingle();

        // O job é a fonte de verdade do progresso. Se o pedido ficou com um
        // estado atrasado (ex.: aceite por oferta sem target_provider_id),
        // seguimos o orçamento/job em vez de continuar à procura de mestre.
        const { data: job } = await supabase
          .from('jobs')
          .select('id, status')
          .eq('request_id', requestId)
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (job && !navegouRef.current) {
          if (job.status === 'price_proposed' || job.status === 'puxado' || job.status === 'price_agreed') {
            await tratarAceitacao(req?.target_provider_id ?? null, job.status);
            abrirOrcamento(job.id);
            return;
          }
          if (['en_route', 'arrived', 'in_service', 'in_progress', 'awaiting_confirmation'].includes(job.status)) {
            navegouRef.current = true;
            router.replace({
              pathname: '/pedido/mestre-a-caminho',
              params: { jobId: job.id }
            });
            return;
          }
        }

        if (req) {
          console.log('📡 Estado do pedido via polling:', req.status);
          await tratarEstado(req);
        }
      } catch (err) {
        console.warn('Erro ao verificar estado do pedido:', err);
      }
    };

    verificarEstadoPedido();
    pollTimer = setInterval(verificarEstadoPedido, 2000);

    // 2. Subscrição Realtime instantânea
    const clientChannelId = `client_req_${requestId}_${Date.now()}`;
    const channel = supabase
      .channel(clientChannelId)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'service_requests',
          filter: `id=eq.${requestId}`,
        },
        async (payload) => {
          if (payload.new) {
            console.log('✅ Estado do pedido via Realtime:', payload.new.status);
            await tratarEstado(payload.new as { status: string; target_provider_id: string | null });
          }
        }
      )
      .subscribe((status) => {
        console.log(`📡 Cliente Realtime Status [${clientChannelId}]:`, status);
      });

    // 3. Rondas de procura (indicador visual). O pedido continua aberto no
    // servidor, por isso o polling nunca é desligado: um mestre pode aceitar
    // depois das rondas e o cliente tem de continuar a detectar o orçamento.
    timer = setInterval(() => {
      setRondaAtual((prev) => {
        if (prev >= RONDAS.length - 1) {
          clearInterval(timer);
          setEsgotado(true);
          return prev;
        }
        return prev + 1;
      });
    }, 35000);

    return () => {
      clearInterval(timer);
      clearInterval(pollTimer);
      supabase.removeChannel(channel);
    };
  }, [requestId]);

  const handleCancelarPedido = async () => {
    if (requestId) {
      const { error } = await supabase
        .from('service_requests')
        .update({ status: 'cancelled', updated_at: new Date().toISOString() })
        .eq('id', requestId)
        .in('status', ['open', 'in_negotiation'])
      if (error) {
        mostrarAlerta('Erro', error.message || 'Não foi possível cancelar o pedido.')
        return
      }
    }
    router.replace('/pedidos')
  }

  if (aceite) {
    return (
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: '#0F2D1A', flexGrow: 1 }]}>
        <Text style={{ fontSize: 60, marginBottom: 16 }}>🎉</Text>
        <Text style={{ fontSize: 28, fontWeight: '900', color: '#F5F0E8', textAlign: 'center', marginBottom: 10 }}>
          Mestre Encontrado!
        </Text>
        <Text style={{ fontSize: 20, fontWeight: '800', color: '#F2C94C', textAlign: 'center', marginBottom: 8 }}>
          {mestreDados.nome}
        </Text>
        <Text style={{ fontSize: 14, color: '#E2E8F0', textAlign: 'center', marginBottom: 24, paddingHorizontal: 16, lineHeight: 22 }}>
          ⭐ {mestreDados.nota} · O profissional aceitou atender o seu pedido e está a analisar o problema para propor o valor no sistema.
        </Text>

        <View style={{ backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, padding: 16, marginBottom: 28, width: '100%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' }}>
          <Text style={{ color: '#4ADE80', fontWeight: 'bold', fontSize: 13, marginBottom: 4 }}>
            🔒 Regra de Segurança Bué de Mestres
          </Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 12, lineHeight: 18 }}>
            O mestre só inicia a deslocação após o acordo do preço e confirmação do pagamento retido (Escrow).
          </Text>
        </View>

        {totalInfo && (
          <View style={{ backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, padding: 14, marginBottom: 20, width: '100%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' }}>
            <Text style={{ color: '#F2C94C', fontWeight: '900', fontSize: 11, letterSpacing: 1, marginBottom: 8 }}>TOTAL DO PEDIDO</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>Serviço · {totalInfo.fault_label}</Text>
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>MT {Number(totalInfo.service_amount).toLocaleString('pt-MZ')}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 }}>
              <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: 12 }}>Deslocação</Text>
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '800' }}>MT {Number(totalInfo.travel_amount).toLocaleString('pt-MZ')}</Text>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.2)', paddingTop: 8 }}>
              <Text style={{ color: '#fff', fontSize: 14, fontWeight: '900' }}>Total</Text>
              <Text style={{ color: '#4ADE80', fontSize: 15, fontWeight: '900' }}>MT {Number(totalInfo.total_amount).toLocaleString('pt-MZ')}</Text>
            </View>
          </View>
        )}

        {temProposta ? (
          <TouchableOpacity 
            style={[styles.btnPrimary, { backgroundColor: '#F2C94C', borderColor: '#F2C94C', width: '100%' }]} 
            onPress={() => router.replace({
              pathname: '/pedido/proposta-preco',
              params: {
                jobId: requestId || '',
                mestreNome: mestreDados.nome,
                categoriaEmoji: '🔧'
              }
            })}
          >
            <Text style={[styles.btnText, { color: '#1A1A2E' }]}>VER ORÇAMENTO & NEGOCIAR →</Text>
          </TouchableOpacity>
        ) : (
          <View style={{ width: '100%', alignItems: 'center' }}>
            <ActivityIndicator color="#F2C94C" />
            <Text style={{ color: '#E2E8F0', fontSize: 13, fontWeight: '700', marginTop: 10, textAlign: 'center' }}>
              Mestre aceitou! A aguardar o orçamento...
            </Text>
          </View>
        )}
      </ScrollView>
    )
  }

  if (erro) {
    return (
      <ScrollView contentContainerStyle={[styles.container, { flexGrow: 1 }]}>
        <Text style={styles.esgotadoIcon}>⚠️</Text>
        <Text style={styles.esgotadoTitle}>Não foi possível criar o pedido</Text>
        <Text style={styles.esgotadoDesc}>{erro}</Text>
        <TouchableOpacity style={styles.btnPrimary} onPress={() => router.replace('/')}>
          <Text style={styles.btnText}>Voltar ao Início</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btnOutline} onPress={() => router.replace('/pedidos')}>
          <Text style={styles.btnOutlineText}>Ver e cancelar os meus pedidos</Text>
        </TouchableOpacity>
      </ScrollView>
    )
  }

  if (expirado) {
    return (
      <ScrollView contentContainerStyle={[styles.container, { flexGrow: 1 }]}>
        <Text style={styles.esgotadoIcon}>⌛</Text>
        <Text style={styles.esgotadoTitle}>Negociação expirada</Text>
        <Text style={styles.esgotadoDesc}>
          O prazo para responder ao orçamento terminou e o pedido foi reaberto para outros mestres.
        </Text>
        <TouchableOpacity style={styles.btnPrimary} onPress={() => router.replace('/')}>
          <Text style={styles.btnText}>Voltar ao Início</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btnOutline} onPress={handleCancelarPedido}>
          <Text style={styles.btnOutlineText}>Cancelar pedido</Text>
        </TouchableOpacity>
      </ScrollView>
    )
  }

  if (esgotado) {
    return (
      <ScrollView contentContainerStyle={[styles.container, { flexGrow: 1 }]}>
        <Text style={styles.esgotadoIcon}>😔</Text>
        <Text style={styles.esgotadoTitle}>Nenhum mestre disponível</Text>
        <Text style={styles.esgotadoDesc}>
          Não encontrámos nenhum {params.categoriaNome} disponível na tua zona neste momento.
        </Text>
        <TouchableOpacity style={styles.btnPrimary} onPress={() => router.replace('/')}>
          <Text style={styles.btnText}>Voltar ao Início</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btnOutline} onPress={handleCancelarPedido}>
          <Text style={styles.btnOutlineText}>Cancelar pedido</Text>
        </TouchableOpacity>
      </ScrollView>
    )
  }

  return (
    <ScrollView style={styles.mainScroll} contentContainerStyle={styles.scrollContent}>
      {/* Barra de Topo com Foto e Nome do Usuário */}
      <View style={styles.topProfileBar}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Text style={styles.backButtonText}>←</Text>
        </TouchableOpacity>
        <View style={styles.userProfileBadge}>
          <Image
            source={{ uri: profile?.avatar_url || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80' }}
            style={styles.userAvatar}
          />
          <View>
            <Text style={styles.userName} numberOfLines={1}>{profile?.full_name || 'Cliente 1'}</Text>
            <Text style={styles.userRole}>👤 Cliente</Text>
          </View>
        </View>
      </View>

      {/* Animação de radar */}
      <View style={styles.radarContainer}>
        <Animated.View style={[styles.radarOuter, { transform: [{ scale: pulseAnim }] }]} />
        <Animated.View style={[styles.radarMid, { transform: [{ scale: pulseAnim }], opacity: 0.6 }]} />
        <View style={styles.radarCenter}>
          <Text style={styles.radarEmoji}>📍</Text>
        </View>
      </View>

      <Text style={styles.titulo}>A procurar mestre</Text>
      <Text style={styles.subtitulo}>{params.categoriaNome}</Text>

      {params.referencia ? (
        <View style={styles.addressPill}>
          <Text style={styles.addressText} numberOfLines={2}>
            🛣️ {params.referencia}
          </Text>
        </View>
      ) : null}

      {totalInfo && (
        <View style={{ width: '100%', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10, padding: 12, marginBottom: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' }}>
          <Text style={{ color: '#F2C94C', fontWeight: '800', fontSize: 10, letterSpacing: 1, marginBottom: 6 }}>VALOR PREVISTO · SERVIÇO + DESLOCAÇÃO</Text>
          <Text style={{ color: '#E2E8F0', fontSize: 12, lineHeight: 18 }}>
            {totalInfo.fault_label}: MT {Number(totalInfo.service_amount).toLocaleString('pt-MZ')} + deslocação MT {Number(totalInfo.travel_amount).toLocaleString('pt-MZ')} = {' '}
            <Text style={{ color: '#4ADE80', fontWeight: '900' }}>MT {Number(totalInfo.total_amount).toLocaleString('pt-MZ')}</Text>
          </Text>
        </View>
      )}

      {onlineCount !== null && (
        <View style={{ backgroundColor: onlineCount > 0 ? 'rgba(74, 222, 128, 0.15)' : 'rgba(242, 201, 76, 0.15)', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, marginBottom: 24, borderWidth: 1, borderColor: onlineCount > 0 ? 'rgba(74, 222, 128, 0.3)' : 'rgba(242, 201, 76, 0.3)' }}>
          <Text style={{ color: onlineCount > 0 ? '#4ADE80' : '#F2C94C', fontSize: 13, fontWeight: '700' }}>
            {onlineCount > 0 ? `🟢 ${onlineCount} mestre(s) online nesta especialidade` : '⏳ A aguardar resposta dos mestres...'}
          </Text>
        </View>
      )}

      {/* Indicador de ronda */}
      <View style={styles.rondasContainer}>
        {RONDAS.map((r, i) => (
          <View key={r.ronda} style={styles.rondaRow}>
            <View style={[
              styles.rondaDot,
              i < rondaAtual && styles.rondaDotDone,
              i === rondaAtual && styles.rondaDotActive,
            ]} />
            <Text style={[
              styles.rondaLabel,
              i === rondaAtual && styles.rondaLabelActive,
              i < rondaAtual && styles.rondaLabelDone,
            ]}>
              {r.label}
            </Text>
            {i < rondaAtual && <Text style={styles.rondaCheck}>✓</Text>}
          </View>
        ))}
      </View>

      <Text style={styles.hint}>
        Assim que um mestre aceitar, verás o nome, a foto e o tempo estimado de chegada.
      </Text>

      <TouchableOpacity
        style={styles.btnCancel}
        onPress={handleCancelarPedido}
      >
        <Text style={styles.btnCancelText}>Cancelar pedido</Text>
      </TouchableOpacity>
    </ScrollView>
  )
}

const TINTA = '#1A1A2E'
const PAPEL = '#F5F0E8'
const AMARELO = '#F2C94C'
const ZINCO = '#6B7280'

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: TINTA, alignItems: 'center', justifyContent: 'center', padding: 24, paddingTop: 48 },
  mainScroll: { flex: 1, backgroundColor: TINTA },
  scrollContent: { flexGrow: 1, alignItems: 'center', padding: 24, paddingTop: 48, paddingBottom: 32 },
  topProfileBar: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  backButton: {
    padding: 8,
  },
  backButtonText: {
    color: '#fff',
    fontSize: 24,
    fontWeight: '700',
  },
  userProfileBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 12,
    paddingVertical: 6,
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
  addressPill: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.15)',
    marginBottom: 24,
    maxWidth: '90%',
  },
  addressText: {
    color: '#E2E8F0',
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
  },
  radarContainer: { width: 180, height: 180, alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  radarOuter: { position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: 'rgba(242,201,76,0.08)', borderWidth: 1, borderColor: 'rgba(242,201,76,0.15)' },
  radarMid: { position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: 'rgba(242,201,76,0.12)', borderWidth: 1, borderColor: 'rgba(242,201,76,0.25)' },
  radarCenter: { width: 64, height: 64, borderRadius: 32, backgroundColor: AMARELO, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: '#fff' },
  radarEmoji: { fontSize: 28 },
  titulo: { fontSize: 26, fontWeight: '900', color: PAPEL, textAlign: 'center', letterSpacing: -0.5, marginBottom: 6 },
  subtitulo: { fontSize: 16, color: AMARELO, fontWeight: '700', marginBottom: 40 },
  rondasContainer: { width: '100%', gap: 16, marginBottom: 32 },
  rondaRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rondaDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.15)' },
  rondaDotActive: { backgroundColor: AMARELO, width: 12, height: 12, borderRadius: 6 },
  rondaDotDone: { backgroundColor: '#4ADE80' },
  rondaLabel: { flex: 1, color: 'rgba(255,255,255,0.35)', fontSize: 14 },
  rondaLabelActive: { color: PAPEL, fontWeight: '700' },
  rondaLabelDone: { color: 'rgba(255,255,255,0.55)', textDecorationLine: 'line-through' },
  rondaCheck: { color: '#4ADE80', fontWeight: '900', fontSize: 14 },
  hint: { fontSize: 13, color: 'rgba(255,255,255,0.45)', textAlign: 'center', lineHeight: 20, marginBottom: 40 },
  btnCancel: { paddingVertical: 14, paddingHorizontal: 32, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  btnCancelText: { color: 'rgba(255,255,255,0.5)', fontWeight: '600', fontSize: 14 },
  // Ecrã esgotado
  esgotadoIcon: { fontSize: 56, marginBottom: 16 },
  esgotadoTitle: { fontSize: 22, fontWeight: '900', color: PAPEL, textAlign: 'center', marginBottom: 12 },
  esgotadoDesc: { fontSize: 14, color: 'rgba(255,255,255,0.55)', textAlign: 'center', lineHeight: 22, marginBottom: 40 },
  btnPrimary: { width: '100%', backgroundColor: AMARELO, borderRadius: 6, paddingVertical: 18, alignItems: 'center', borderWidth: 2, borderColor: '#fff', marginBottom: 12 },
  btnText: { color: TINTA, fontWeight: '900', fontSize: 14, textTransform: 'uppercase', letterSpacing: 1 },
  btnOutline: { width: '100%', paddingVertical: 16, borderRadius: 6, borderWidth: 2, borderColor: 'rgba(255,255,255,0.3)', alignItems: 'center' },
  btnOutlineText: { color: PAPEL, fontWeight: '700', fontSize: 14 },
})
