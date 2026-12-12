import { View, Text, StyleSheet, TouchableOpacity, Image, Linking, ActivityIndicator, ScrollView, SafeAreaView, StatusBar } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { useLocalSearchParams, router } from 'expo-router'
import { useState, useEffect } from 'react'
import { supabase } from '../../lib/supabase'
import MapaTracking from '../../components/MapaTracking'
import { parseGeoPoint, distanceMeters, type GeoPoint } from '../../lib/geo'

import { apiFetch } from '@/lib/api'
import { PaySuiteModal } from '../../components/PaySuiteModal'
import { IconButton } from '@/components/v2'
import { colors, radius, shadows } from '@/lib/theme'

export default function MestreACaminhoScreen() {
  const params = useLocalSearchParams<{
    jobId: string
    mestreNome?: string
    mestreFoto?: string
    mestreNota?: string
    distanciaM?: string
    etaMinutos?: string
    categoriaEmoji?: string
  }>()

  const [jobStatus, setJobStatus] = useState<'a_preparar' | 'en_route' | 'arrived' | 'in_service' | 'awaiting_confirmation' | 'completed' | 'disputed'>('a_preparar')
  const [transporteUtilizado, setTransporteUtilizado] = useState<string>('carro_proprio')
  const [addendum, setAddendum] = useState<any>(null)
  const [addendumPagando, setAddendumPagando] = useState(false)
  const [paySuiteCheckoutUrl, setPaySuiteCheckoutUrl] = useState<string | null>(null)
  const [paySuiteModalVisible, setPaySuiteModalVisible] = useState(false)
  const [providerPoint, setProviderPoint] = useState<GeoPoint | null>(null)
  const [clientPoint, setClientPoint] = useState<GeoPoint | null>(null)
  const [empresaInfo, setEmpresaInfo] = useState<{ trade_name: string; legal_name: string } | null>(null)
  const [mestreAtribuido, setMestreAtribuido] = useState<{ full_name: string; avatar_url: string | null } | null>(null)
  const [qrStartReady, setQrStartReady] = useState(false)
  // on_site (mestre vem), remote (online), pickup (cliente vai ao mestre), delivery (estafeta)
  const [modoExecucao, setModoExecucao] = useState<string>('on_site')
  const [moradaMestre, setMoradaMestre] = useState<{ address: string | null; lat: number | null; lng: number | null } | null>(null)
  const [qrFinishReady, setQrFinishReady] = useState(false)

  const [mestreInfo, setMestreInfo] = useState({
    nome: params.mestreNome || 'Mestre',
    nota: params.mestreNota || '5.0',
    avatar: params.mestreFoto || 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    categoria: 'Mecânico',
  })

  // Distância real entre a posição partilhada pelo mestre e o local do
  // cliente. Antes usava valores fixos (2.1 km / 8 min) que apareciam mesmo
  // quando ambos estavam no mesmo sítio.
  const distanciaMetros =
    providerPoint && clientPoint
      ? distanceMeters(providerPoint, clientPoint)
      : params.distanciaM
        ? Number(params.distanciaM)
        : null

  const distanciaLabel =
    distanciaMetros == null
      ? '—'
      : distanciaMetros < 1000
        ? `${Math.round(distanciaMetros)} m`
        : `${(distanciaMetros / 1000).toFixed(1)} km`

  const etaMinutos =
    distanciaMetros == null
      ? params.etaMinutos ?? null
      : Math.max(1, Math.round((distanciaMetros / 1000 / 20) * 60))

  const categoriaEmoji = params.categoriaEmoji ?? '🔧'

  const transporteDesc = transporteUtilizado === 'chapa' ? '🚐 Chapa' :
                         transporteUtilizado === 'moto' ? '🏍️ Moto/Txopela' :
                         transporteUtilizado === 'tpm' ? '🚌 TPM (Autocarro)' :
                         transporteUtilizado === 'amigo' ? '🤝 Boleia' :
                         transporteUtilizado === 'a_pe' ? '🚶 A pé' : '🚗 Carro Pessoal'

  useEffect(() => {
    if (!params.jobId) return

    let pollTimer: NodeJS.Timeout

    const verificarProgressoMestre = async () => {
      try {
        const { data: job } = await supabase
          .from('jobs')
          .select('id, request_id, provider_id, status, transport_mode, cancel_reason, arrived_at, provider_lat, provider_lng')
          .or(`id.eq.${params.jobId},request_id.eq.${params.jobId}`)
          .maybeSingle()

        if (job) {
          if (job.provider_lat != null && job.provider_lng != null) {
            setProviderPoint({ lat: Number(job.provider_lat), lng: Number(job.provider_lng) })
          }

          if (job.request_id) {
            const { data: request } = await supabase
              .from('service_requests')
              .select('location, fulfillment_mode')
              .eq('id', job.request_id)
              .maybeSingle()
            if (request?.fulfillment_mode) setModoExecucao(request.fulfillment_mode)
            const point = parseGeoPoint(request?.location)
            if (point) setClientPoint(point)
          }
          const { data: addenda } = await supabase
            .from('job_addenda')
            .select('*')
            .eq('job_id', job.id)
            .order('created_at', { ascending: false })
            .limit(1)
          setAddendum(addenda?.[0] || null)

          if (job.provider_id) {
            const { data: provider } = await supabase
              .from('provider_profiles')
              .select('business_name, address, lat, lng, profiles:profile_id(full_name, avatar_url)')
              .eq('profile_id', job.provider_id)
              .maybeSingle()
            if (provider) {
              setMoradaMestre({
                address: (provider as any).address ?? null,
                lat: (provider as any).lat != null ? Number((provider as any).lat) : null,
                lng: (provider as any).lng != null ? Number((provider as any).lng) : null,
              })
              setMestreAtribuido({
                full_name:
                  (provider.profiles as any)?.full_name || provider.business_name || 'Mestre',
                avatar_url: (provider.profiles as any)?.avatar_url || null,
              })
            }

            const { data: companyMaster } = await supabase
              .from('company_masters')
              .select('company:company_id(trade_name, legal_name)')
              .eq('provider_id', job.provider_id)
              .maybeSingle()
            setEmpresaInfo((companyMaster as any)?.company || null)
          }
          const modo = job.transport_mode || job.cancel_reason
          if (modo) {
            setTransporteUtilizado(modo)
          }

          if (job.status === 'en_route') {
            setJobStatus('en_route')
          } else if (job.status === 'arrived') {
            setJobStatus('arrived')
          } else if (job.status === 'in_service') {
            setJobStatus('in_service')
          } else if (job.status === 'awaiting_confirmation') {
            setJobStatus('awaiting_confirmation')
          } else if (job.status === 'completed') {
            setJobStatus('completed')
          } else if (job.status === 'disputed') {
            setJobStatus('disputed')
          } else {
            setJobStatus('a_preparar')
          }
        }

        try {
          const qrRes = await apiFetch(`/api/jobs/qr/status?jobId=${encodeURIComponent(params.jobId)}`)
          const qrData = await qrRes.json().catch(() => ({}))
          if (qrData?.ok) {
            setQrStartReady(Boolean(qrData.startReady))
            setQrFinishReady(Boolean(qrData.finishReady))
          }
        } catch {
          // QR é opcional em caso de falha de rede
        }
      } catch (err) {
        console.warn('Erro ao verificar progresso do mestre:', err)
      }
    }

    verificarProgressoMestre()
    pollTimer = setInterval(verificarProgressoMestre, 2000)

    const channel = supabase
      .channel(`client_track_${params.jobId}_${Date.now()}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'jobs' },
        () => verificarProgressoMestre()
      )
      .subscribe()

    return () => {
      clearInterval(pollTimer)
      supabase.removeChannel(channel)
    }
  }, [params.jobId])

  const pagarAditamento = async (method: 'mpesa' | 'emola' | 'card') => {
    if (!addendum?.id) return
    try {
      setAddendumPagando(true)
      const res = await apiFetch(`/api/payments/addendum/charge`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ addendumId: addendum.id, method })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || 'Não foi possível iniciar o pagamento do aditamento.')
      }
      if (data.checkoutUrl) {
        setPaySuiteCheckoutUrl(data.checkoutUrl)
        setPaySuiteModalVisible(true)
      }
      let tries = 0
      const timer = setInterval(async () => {
        tries += 1
        try {
          const statusRes = await apiFetch(
            `/api/payments/addendum/status?addendumId=${encodeURIComponent(addendum.id)}`
          )
          const statusData = await statusRes.json().catch(() => ({}))
          if (statusData?.paid) {
            clearInterval(timer)
            setPaySuiteModalVisible(false)
            setAddendum((prev: any) => ({ ...prev, status: 'held' }))
            Alert.alert('Aditamento pago', 'O valor adicional ficou retido em segurança.')
          } else if (statusData?.failed) {
            clearInterval(timer)
            setPaySuiteModalVisible(false)
            setAddendum((prev: any) => ({ ...prev, status: 'failed' }))
            Alert.alert('Pagamento não concluído', 'O pagamento do aditamento foi cancelado ou recusado.')
          }
        } catch {
          // continua a tentar
        }
        if (tries > 120) clearInterval(timer)
      }, 3000)
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Falha ao pagar o aditamento.')
    } finally {
      setAddendumPagando(false)
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.paper} />
    <ScrollView style={styles.container} contentContainerStyle={styles.scrollContent}>
      {/* Mapa de Acompanhamento */}
      <View style={styles.mapWrapper}>
        <MapaTracking provider={providerPoint} client={clientPoint} />
        <View style={styles.mapBack}>
          <IconButton icon="←" label="Voltar" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </View>
        <View style={styles.mapOverlay}>
          <Text style={styles.mapOverlayText}>
            {jobStatus === 'a_preparar' && modoExecucao === 'remote' ? 'Pagamento Retido · Serviço online' :
             jobStatus === 'a_preparar' && modoExecucao === 'pickup' ? 'Pagamento Retido · Vai ter com o mestre' :
             jobStatus === 'a_preparar' ? 'Pagamento Retido · Mestre a preparar saída' :
             jobStatus === 'en_route' ? `Mestre a caminho (${transporteDesc})` :
             jobStatus === 'arrived' ? 'Mestre chegou ao ponto de encontro!' :
             jobStatus === 'in_service' ? 'Serviço em execução' :
             jobStatus === 'awaiting_confirmation' ? 'Mestre terminou — confirma o serviço' :
             jobStatus === 'disputed' ? 'Disputa em análise pela equipa de apoio' :
             'Serviço concluído'}
          </Text>
        </View>
      </View>

      {/* Painel Inferior */}
      <View style={styles.painel}>
        <View style={styles.dragHandle} />

        {/* Notificação de Estado */}
        {jobStatus === 'a_preparar' && modoExecucao === 'remote' && (
          <View style={styles.prepararBox}>
            <Text style={styles.prepararBoxTitulo}>🔒 PAGAMENTO CONFIRMADO (ESCROW)</Text>
            <Text style={styles.prepararBoxTexto}>
              Este serviço é online. Combina com o mestre pelo chat a hora e a forma da sessão. O pagamento só é libertado quando confirmares que o serviço foi feito.
            </Text>
          </View>
        )}

        {jobStatus === 'a_preparar' && modoExecucao === 'pickup' && (
          <View style={styles.prepararBox}>
            <Text style={styles.prepararBoxTitulo}>🔒 PAGAMENTO CONFIRMADO · VAI TER COM O MESTRE</Text>
            <Text style={styles.prepararBoxTexto}>
              {moradaMestre?.address
                ? `Morada do mestre: ${moradaMestre.address}.`
                : 'Combina com o mestre pelo chat o local de entrega.'}{' '}
              O mestre inicia o serviço quando chegares.
            </Text>
            {moradaMestre?.lat != null && moradaMestre?.lng != null && (
              <TouchableOpacity
                onPress={() => Linking.openURL(`https://maps.google.com/?q=${moradaMestre.lat},${moradaMestre.lng}`)}
                activeOpacity={0.8}
              >
                <Text style={[styles.prepararBoxTexto, { fontWeight: '900', marginTop: 8 }]}>🗺️ Abrir no mapa</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {jobStatus === 'a_preparar' && modoExecucao !== 'remote' && modoExecucao !== 'pickup' && (
          <View style={styles.prepararBox}>
            <Text style={styles.prepararBoxTitulo}>🔒 PAGAMENTO CONFIRMADO (ESCROW)</Text>
            <Text style={styles.prepararBoxTexto}>
              O mestre recebeu a confirmação do pagamento e está a preparar os materiais para iniciar a deslocação.
            </Text>
          </View>
        )}

        {jobStatus === 'en_route' && (
          <View style={styles.aCaminhoBox}>
            <Text style={styles.aCaminhoBoxTitulo}>🚗 MESTRE EM DESLOCAÇÃO</Text>
            <Text style={styles.aCaminhoBoxTexto}>
              O profissional está a deslocar-se de {transporteDesc}. Acompanhe a aproximação no mapa.
            </Text>
          </View>
        )}

        {jobStatus === 'arrived' && (
          <View style={styles.chegouBox}>
            <Text style={styles.chegouBoxTitulo}>📍 O MESTRE CHEGOU AO LOCAL!</Text>
            <Text style={styles.chegouBoxTexto}>
              O profissional está no ponto de encontro consigo para iniciar a execução do serviço acordado.
            </Text>
          </View>
        )}

        {jobStatus === 'in_service' && (
          <View style={styles.prepararBox}>
            <Text style={styles.prepararBoxTitulo}>🛠️ SERVIÇO EM EXECUÇÃO</Text>
            <Text style={styles.prepararBoxTexto}>
              O mestre está a realizar o trabalho. O pagamento continua retido até confirmares a conclusão.
            </Text>
          </View>
        )}

        {jobStatus === 'awaiting_confirmation' && (
          <View style={styles.chegouBox}>
            <Text style={styles.chegouBoxTitulo}>✅ O MESTRE TERMINOU O SERVIÇO</Text>
            <Text style={styles.chegouBoxTexto}>
              Verifica o trabalho realizado. Se estiver tudo bem, confirma para libertar o pagamento ao mestre.
            </Text>
          </View>
        )}

        {jobStatus === 'completed' && (
          <View style={styles.chegouBox}>
            <Text style={styles.chegouBoxTitulo}>🏆 SERVIÇO CONCLUÍDO</Text>
            <Text style={styles.chegouBoxTexto}>
              Confirmaste a conclusão e o pagamento foi libertado ao mestre. Podes avaliar o trabalho.
            </Text>
          </View>
        )}

        {jobStatus === 'disputed' && (
          <View style={styles.prepararBox}>
            <Text style={styles.prepararBoxTitulo}>🛡️ DISPUTA EM ANÁLISE</Text>
            <Text style={styles.prepararBoxTexto}>
              O pagamento continua retido até a equipa de apoio resolver a situação. Acompanha pelo suporte.
            </Text>
          </View>
        )}

        {addendum && (
          <View style={styles.addendumBox}>
            <Text style={styles.addendumTitulo}>➕ ADITAMENTO DE ORÇAMENTO</Text>
            <Text style={styles.addendumValor}>
              MT {Number(addendum.amount).toLocaleString('pt-MZ')}
            </Text>
            {addendum.description ? (
              <Text style={styles.addendumDesc}>{addendum.description}</Text>
            ) : null}

            {addendum.status === 'held' || addendum.status === 'released' ? (
              <Text style={styles.addendumOk}>✓ Pago e retido em segurança.</Text>
            ) : addendum.status === 'failed' ? (
              <Text style={styles.addendumFalhou}>O pagamento não foi concluído. Tenta novamente:</Text>
            ) : (
              <Text style={styles.addendumPendente}>Paga o valor adicional para continuar:</Text>
            )}

            {(addendum.status === 'pending_payment' || addendum.status === 'failed') && (
              <View style={styles.addendumMethods}>
                <TouchableOpacity
                  style={styles.addendumMethodBtn}
                  onPress={() => pagarAditamento('mpesa')}
                  disabled={addendumPagando}
                >
                  <Text style={styles.addendumMethodText}>M-Pesa</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.addendumMethodBtn}
                  onPress={() => pagarAditamento('emola')}
                  disabled={addendumPagando}
                >
                  <Text style={styles.addendumMethodText}>e-Mola</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.addendumMethodBtn}
                  onPress={() => pagarAditamento('card')}
                  disabled={addendumPagando}
                >
                  <Text style={styles.addendumMethodText}>Cartão</Text>
                </TouchableOpacity>
              </View>
            )}
            {addendumPagando && <ActivityIndicator color={colors.blue} />}
          </View>
        )}

        {empresaInfo && (
          <View style={styles.empresaBox}>
            <Text style={styles.empresaLabel}>EMPRESA PRESTADORA</Text>
            <Text style={styles.empresaNome}>{empresaInfo.trade_name || empresaInfo.legal_name}</Text>
            <Text style={styles.empresaMestre}>
              Mestre atribuído: {mestreAtribuido?.full_name || mestreInfo.nome}
            </Text>
          </View>
        )}

        <TouchableOpacity
          style={styles.reportarBtn}
          onPress={() => router.push({ pathname: '/reportar-mestre', params: { jobId: params.jobId } })}
          activeOpacity={0.8}
        >
          <Text style={styles.reportarText}>⚠ Mestre diferente do atribuído? Reportar</Text>
        </TouchableOpacity>

        {/* Informações Reais do Mestre */}
        <View style={styles.mestreRow}>
          <Image
            source={{ uri: mestreInfo.avatar }}
            style={styles.mestreAvatarImg}
          />
          <View style={styles.mestreInfo}>
            <Text style={styles.mestreNome}>{mestreInfo.nome}</Text>
            <Text style={styles.mestreNota}>⭐ {mestreInfo.nota} · Mestre Verificado ✓</Text>
          </View>
        </View>

        {/* ETA (só quando o mestre se desloca ao cliente) */}
        {modoExecucao === 'on_site' && (
        <View style={styles.etaCard}>
          <View style={styles.etaItem}>
            <Text style={styles.etaValor}>
              {jobStatus === 'arrived' ? '0 min' : etaMinutos != null ? `${etaMinutos} min` : '—'}
            </Text>
            <Text style={styles.etaLabel}>Previsão</Text>
          </View>
          <View style={styles.etaDivider} />
          <View style={styles.etaItem}>
            <Text style={styles.etaValor}>
              {jobStatus === 'arrived' ? 'No local' : distanciaLabel}
            </Text>
            <Text style={styles.etaLabel}>Distância</Text>
          </View>
          <View style={styles.etaDivider} />
          <View style={styles.etaItem}>
            <Text style={styles.etaValor}>{transporteDesc.split(' ')[0]}</Text>
            <Text style={styles.etaLabel}>Transporte</Text>
          </View>
        </View>
        )}

        {qrStartReady && (
          <TouchableOpacity
            style={[styles.btnAcompanharServico, { backgroundColor: colors.blue }]}
            onPress={() => router.push({ pathname: '/scan-qr', params: { jobId: params.jobId, phase: 'start' } })}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAcompanharServicoText}>📷 Ler QR de início</Text>
          </TouchableOpacity>
        )}

        {qrFinishReady && (
          <TouchableOpacity
            style={[styles.btnAcompanharServico, { backgroundColor: colors.navy }]}
            onPress={() => router.push({ pathname: '/scan-qr', params: { jobId: params.jobId, phase: 'finish' } })}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAcompanharServicoText}>📷 Ler QR de conclusão</Text>
          </TouchableOpacity>
        )}

        {jobStatus === 'arrived' && (
          <TouchableOpacity 
            style={styles.btnAcompanharServico} 
            onPress={() => router.push({ pathname: '/pedido/confirmar', params: { jobId: params.jobId } })}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAcompanharServicoText}>🔧 Acompanhar execução do serviço</Text>
          </TouchableOpacity>
        )}

        {jobStatus === 'awaiting_confirmation' && (
          <TouchableOpacity 
            style={styles.btnAcompanharServico} 
            onPress={() => router.push({ pathname: '/pedido/confirmar', params: { jobId: params.jobId } })}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAcompanharServicoText}>✓ Verificar e confirmar conclusão</Text>
          </TouchableOpacity>
        )}

        {jobStatus === 'completed' && (
          <TouchableOpacity 
            style={styles.btnAcompanharServico} 
            onPress={() => router.push({ pathname: '/avaliar', params: { jobId: params.jobId } })}
            activeOpacity={0.8}
          >
            <Text style={styles.btnAcompanharServicoText}>⭐ Avaliar o mestre</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.btnChat}
          onPress={() => router.push({ pathname: '/chat', params: { jobId: params.jobId } })}
          activeOpacity={0.8}
        >
          <Text style={styles.btnChatText}>💬 Falar com o mestre</Text>
        </TouchableOpacity>

        <Text style={styles.aviso}>
          🔒 Segurança Bué de Mestres: Sem dinheiro em mão. O pagamento foi retido na plataforma e só é libertado após confirmar a conclusão.
        </Text>
      </View>

      <PaySuiteModal
        visible={paySuiteModalVisible}
        checkoutUrl={paySuiteCheckoutUrl}
        onClose={() => setPaySuiteModalVisible(false)}
        title="Pagamento de Aditamento - PaySuite"
      />
    </ScrollView>
    </SafeAreaView>
  )
}

const statusBox = {
  borderRadius: radius.lg,
  padding: 14,
  marginBottom: 12,
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.paper },
  container: { flex: 1, backgroundColor: colors.paper },
  scrollContent: { flexGrow: 1, paddingBottom: 24 },
  mapWrapper: { position: 'relative', height: 220 },
  mapBack: { position: 'absolute', top: 12, left: 12, zIndex: 5 },
  mapOverlay: {
    position: 'absolute',
    top: 12,
    left: 64,
    right: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.line,
    ...shadows.card,
  },
  mapOverlayText: { color: colors.ink, fontWeight: '900', fontSize: 12, textAlign: 'center' },
  empresaBox: { ...statusBox, backgroundColor: colors.soft },
  empresaLabel: { color: colors.blue, fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
  empresaNome: { color: colors.ink, fontSize: 15, fontWeight: '900', marginTop: 2 },
  empresaMestre: { color: colors.muted, fontSize: 12, marginTop: 2 },
  reportarBtn: { paddingVertical: 8, alignItems: 'center', marginBottom: 6 },
  reportarText: { color: colors.red, fontSize: 11, fontWeight: '800' },
  painel: {
    marginTop: -20,
    backgroundColor: colors.paper,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: 18,
    paddingBottom: 32,
  },
  dragHandle: { width: 40, height: 4, backgroundColor: colors.line, borderRadius: 2, alignSelf: 'center', marginBottom: 14 },
  prepararBox: { ...statusBox, backgroundColor: colors.soft },
  prepararBoxTitulo: { color: colors.blue, fontWeight: '900', fontSize: 11, letterSpacing: 0.4, marginBottom: 3 },
  prepararBoxTexto: { color: colors.ink, fontSize: 12, lineHeight: 17 },
  aCaminhoBox: { ...statusBox, backgroundColor: '#FFF4CC' },
  aCaminhoBoxTitulo: { color: '#8A5A00', fontWeight: '900', fontSize: 11, letterSpacing: 0.4, marginBottom: 3 },
  aCaminhoBoxTexto: { color: colors.ink, fontSize: 12, lineHeight: 17 },
  chegouBox: { ...statusBox, backgroundColor: colors.greenSoft },
  chegouBoxTitulo: { color: colors.green, fontWeight: '900', fontSize: 11, letterSpacing: 0.4, marginBottom: 3 },
  chegouBoxTexto: { color: colors.ink, fontSize: 12, lineHeight: 17 },
  addendumBox: {
    ...statusBox,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.yellow,
  },
  addendumTitulo: { color: '#8A5A00', fontWeight: '900', fontSize: 10, letterSpacing: 0.8, marginBottom: 4 },
  addendumValor: { color: colors.ink, fontWeight: '900', fontSize: 22, marginBottom: 4 },
  addendumDesc: { color: colors.muted, fontSize: 12, lineHeight: 16, marginBottom: 8 },
  addendumPendente: { color: colors.ink, fontSize: 12, fontWeight: '700', marginBottom: 8 },
  addendumOk: { color: colors.green, fontSize: 12, fontWeight: '900' },
  addendumFalhou: { color: colors.red, fontSize: 12, fontWeight: '700', marginBottom: 8 },
  addendumMethods: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  addendumMethodBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.md,
    backgroundColor: colors.navy,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addendumMethodText: { color: colors.white, fontWeight: '900', fontSize: 12 },
  mestreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    marginBottom: 12,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  mestreAvatarImg: { width: 52, height: 52, borderRadius: 26, marginRight: 12, backgroundColor: colors.soft },
  mestreInfo: { flex: 1 },
  mestreNome: { fontSize: 17, fontWeight: '900', color: colors.ink, marginBottom: 2 },
  mestreNota: { fontSize: 12, color: colors.muted, fontWeight: '700' },
  etaCard: {
    flexDirection: 'row',
    padding: 14,
    marginBottom: 14,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  etaItem: { flex: 1, alignItems: 'center' },
  etaValor: { fontSize: 15, fontWeight: '900', color: colors.ink, marginBottom: 2 },
  etaLabel: { fontSize: 10, color: colors.muted, fontWeight: '700' },
  etaDivider: { width: 1, backgroundColor: colors.line },
  btnAcompanharServico: {
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 10,
  },
  btnAcompanharServicoText: { color: colors.white, fontWeight: '900', fontSize: 14 },
  btnChat: {
    minHeight: 48,
    borderRadius: radius.md,
    backgroundColor: colors.soft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  btnChatText: { color: colors.blue, fontWeight: '900', fontSize: 13 },
  aviso: { fontSize: 11, color: colors.muted, textAlign: 'center', lineHeight: 16 },
})
