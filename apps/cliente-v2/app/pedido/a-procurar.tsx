import { View, Text, StyleSheet, Animated, ScrollView, ActivityIndicator, SafeAreaView, StatusBar } from 'react-native'
import { useLocalSearchParams, router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/lib/useAuthStore'
import { mostrarAlerta } from '@/lib/alerts'
import { Avatar, Button, ScreenHeader, StatusScreen } from '@/components/v2'
import { colors, formatMoney, radius, shadows } from '@/lib/theme'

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
    horas?: string
    urgenciaEscolhida?: string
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
          // Sem escolha, o pedido continua imediato mas sem sobretaxa de urgência.
          urgency: params.urgencia === 'sos' || params.urgencia === 'today' ? params.urgencia : 'today',
          urgency_chosen: params.urgencia === 'sos' || params.urgencia === 'today',
          location: `POINT(${lng} ${lat})`,
          search_radius_m: 5000,
          fault_id: params.faultId && String(params.faultId).trim() !== '' ? String(params.faultId) : null,
          district_id: Number(params.distritoId) > 0 ? Number(params.distritoId) : null,
          // O valor do serviço é calculado no servidor a partir do catálogo/avaria.
          catalog_id: params.catalogId && String(params.catalogId).trim() !== '' ? String(params.catalogId) : null,
          hours: Number(params.horas) >= 1 ? Number(params.horas) : null,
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
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.inner}>
            <View style={styles.heroCard}>
              <View style={[styles.heroIcon, { backgroundColor: colors.greenSoft }]}>
                <Text style={{ fontSize: 30 }}>🎉</Text>
              </View>
              <Text style={styles.heroTitle}>Mestre encontrado!</Text>
              <Text style={styles.heroName}>{mestreDados.nome}</Text>
              <Text style={styles.heroText}>
                ⭐ {mestreDados.nota} · O mestre aceitou o teu pedido e está a analisar o problema para propor o valor.
              </Text>
            </View>

            <View style={styles.infoBox}>
              <Text style={styles.infoTitle}>🔒 Regra de segurança Bué de Mestres</Text>
              <Text style={styles.infoText}>
                O mestre só inicia a deslocação após o acordo do preço e a confirmação do pagamento retido (escrow).
              </Text>
            </View>

            {totalInfo && (
              <View style={styles.card}>
                <Text style={styles.cardEyebrow}>TOTAL DO PEDIDO</Text>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Serviço · {totalInfo.fault_label}</Text>
                  <Text style={styles.totalValue}>{formatMoney(totalInfo.service_amount)}</Text>
                </View>
                <View style={styles.totalRow}>
                  <Text style={styles.totalLabel}>Deslocação</Text>
                  <Text style={styles.totalValue}>{formatMoney(totalInfo.travel_amount)}</Text>
                </View>
                <View style={[styles.totalRow, styles.totalRowFinal]}>
                  <Text style={styles.totalFinalLabel}>Total</Text>
                  <Text style={styles.totalFinalValue}>{formatMoney(totalInfo.total_amount)}</Text>
                </View>
              </View>
            )}

            {temProposta ? (
              <Button
                label="Ver orçamento e negociar"
                onPress={() => router.replace({
                  pathname: '/pedido/proposta-preco',
                  params: {
                    jobId: requestId || '',
                    mestreNome: mestreDados.nome,
                    categoriaEmoji: '🔧'
                  }
                })}
              />
            ) : (
              <View style={styles.waiting}>
                <ActivityIndicator color={colors.blue} />
                <Text style={styles.waitingText}>Mestre aceitou! A aguardar o orçamento...</Text>
              </View>
            )}
          </View>
        </ScrollView>
      </SafeAreaView>
    )
  }

  if (erro) {
    return (
      <StatusScreen icon="⚠️" tone="red" title="Não foi possível criar o pedido" text={erro}>
        <Button label="Voltar ao início" onPress={() => router.replace('/')} />
        <Button label="Ver e cancelar os meus pedidos" variant="ghost" onPress={() => router.replace('/pedidos')} />
      </StatusScreen>
    )
  }

  if (expirado) {
    return (
      <StatusScreen
        icon="⌛"
        tone="yellow"
        title="Negociação expirada"
        text="O prazo para responder ao orçamento terminou e o pedido foi reaberto para outros mestres."
      >
        <Button label="Voltar ao início" onPress={() => router.replace('/')} />
        <Button label="Cancelar pedido" variant="ghost" onPress={handleCancelarPedido} />
      </StatusScreen>
    )
  }

  if (esgotado) {
    return (
      <StatusScreen
        icon="😔"
        tone="yellow"
        title="Nenhum mestre disponível"
        text={`Não encontrámos nenhum ${params.categoriaNome} disponível na tua zona neste momento.`}
      >
        <Button label="Voltar ao início" onPress={() => router.replace('/')} />
        <Button label="Cancelar pedido" variant="ghost" onPress={handleCancelarPedido} />
      </StatusScreen>
    )
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.inner}>
          <ScreenHeader
            title="A procurar mestre"
            subtitle={params.categoriaNome}
            right={<Avatar uri={profile?.avatar_url} name={profile?.full_name} size={42} />}
          />

          <View style={styles.radarCard}>
            {/* Animação de radar */}
            <View style={styles.radarContainer}>
              <Animated.View style={[styles.radarOuter, { transform: [{ scale: pulseAnim }] }]} />
              <Animated.View style={[styles.radarMid, { transform: [{ scale: pulseAnim }], opacity: 0.6 }]} />
              <View style={styles.radarCenter}>
                <Text style={styles.radarEmoji}>📍</Text>
              </View>
            </View>

            {params.referencia ? (
              <View style={styles.addressPill}>
                <Text style={styles.addressText} numberOfLines={2}>
                  🛣️ {params.referencia}
                </Text>
              </View>
            ) : null}

            {onlineCount !== null && (
              <View style={[styles.onlinePill, { backgroundColor: onlineCount > 0 ? colors.greenSoft : '#FFF4CC' }]}>
                <Text style={[styles.onlineText, { color: onlineCount > 0 ? colors.green : '#8A5A00' }]}>
                  {onlineCount > 0 ? `🟢 ${onlineCount} mestre(s) online nesta especialidade` : '⏳ A aguardar resposta dos mestres...'}
                </Text>
              </View>
            )}
          </View>

          {totalInfo && (
            <View style={styles.card}>
              <Text style={styles.cardEyebrow}>VALOR PREVISTO · SERVIÇO + DESLOCAÇÃO</Text>
              <Text style={styles.totalLabel}>
                {totalInfo.fault_label}: {formatMoney(totalInfo.service_amount)} + deslocação {formatMoney(totalInfo.travel_amount)} ={' '}
                <Text style={{ color: colors.green, fontWeight: '900' }}>{formatMoney(totalInfo.total_amount)}</Text>
              </Text>
            </View>
          )}

          {/* Indicador de ronda */}
          <View style={styles.card}>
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

          <Button label="Cancelar pedido" variant="ghost" onPress={handleCancelarPedido} />
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, padding: 18, paddingBottom: 32 },
  inner: { width: '100%', maxWidth: 640, alignSelf: 'center' },
  card: {
    padding: 16,
    marginBottom: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  cardEyebrow: { color: colors.muted, fontWeight: '900', fontSize: 10, letterSpacing: 0.8, marginBottom: 8 },
  heroCard: {
    alignItems: 'center',
    padding: 22,
    marginBottom: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  heroIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  heroTitle: { fontSize: 20, fontWeight: '900', color: colors.ink },
  heroName: { fontSize: 16, fontWeight: '900', color: colors.blue, marginTop: 4 },
  heroText: { fontSize: 13, color: colors.muted, textAlign: 'center', lineHeight: 19, marginTop: 6 },
  infoBox: { padding: 14, marginBottom: 12, borderRadius: radius.lg, backgroundColor: colors.greenSoft },
  infoTitle: { color: colors.green, fontWeight: '900', fontSize: 12, marginBottom: 3 },
  infoText: { color: colors.ink, fontSize: 12, lineHeight: 17 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, marginBottom: 6 },
  totalRowFinal: { borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 8, marginTop: 2, marginBottom: 0 },
  totalLabel: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 18 },
  totalValue: { color: colors.ink, fontSize: 12, fontWeight: '800' },
  totalFinalLabel: { color: colors.ink, fontSize: 14, fontWeight: '900' },
  totalFinalValue: { color: colors.green, fontSize: 15, fontWeight: '900' },
  waiting: { alignItems: 'center', paddingVertical: 14 },
  waitingText: { color: colors.muted, fontSize: 13, fontWeight: '700', marginTop: 10, textAlign: 'center' },
  radarCard: {
    alignItems: 'center',
    padding: 20,
    marginBottom: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  radarContainer: { width: 170, height: 170, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  radarOuter: { position: 'absolute', width: 170, height: 170, borderRadius: 85, backgroundColor: 'rgba(36,68,200,0.06)', borderWidth: 1, borderColor: 'rgba(36,68,200,0.12)' },
  radarMid: { position: 'absolute', width: 112, height: 112, borderRadius: 56, backgroundColor: 'rgba(36,68,200,0.1)', borderWidth: 1, borderColor: 'rgba(36,68,200,0.2)' },
  radarCenter: { width: 62, height: 62, borderRadius: 31, backgroundColor: colors.yellow, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: colors.white },
  radarEmoji: { fontSize: 26 },
  addressPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: colors.paper,
    marginBottom: 10,
    maxWidth: '100%',
  },
  addressText: { color: colors.ink, fontSize: 12, fontWeight: '700', textAlign: 'center' },
  onlinePill: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill },
  onlineText: { fontSize: 12, fontWeight: '800', textAlign: 'center' },
  rondaRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 7 },
  rondaDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.line },
  rondaDotActive: { backgroundColor: colors.yellow, width: 12, height: 12, borderRadius: 6 },
  rondaDotDone: { backgroundColor: colors.green },
  rondaLabel: { flex: 1, color: colors.muted, fontSize: 13 },
  rondaLabelActive: { color: colors.ink, fontWeight: '900' },
  rondaLabelDone: { color: colors.muted, textDecorationLine: 'line-through' },
  rondaCheck: { color: colors.green, fontWeight: '900', fontSize: 14 },
  hint: { fontSize: 12, color: colors.muted, textAlign: 'center', lineHeight: 18, marginVertical: 14 },
})
