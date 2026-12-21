import { useCallback, useEffect, useState } from 'react'
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native'
import { Alert } from '../lib/alertCompat'
import { router } from 'expo-router'
import { DIGITAL_PURCHASES_ENABLED } from '../lib/storePolicy'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../lib/useAuthStore'
import { loadPlatformRates } from '../lib/rates'

type Plan = {
  id: number
  code: string
  name: string
  price: number
  weekend_priority: boolean
  priority_hours: any
  recurring_visibility: boolean
  rating_boost: number
  badge: string | null
  audience: string
}

type BoostPrice = {
  type: string
  days: number
  price: number
}

type ActiveBoost = {
  id: string
  type: string
  ends_at: string
}

export default function PlanosScreenRoute() {
  // Na versão nativa os planos são apenas informativos (compra só na web,
  // conforme a política das lojas); ver lib/storePolicy.ts.
  return <PlanosScreen />
}

function PlanosScreen() {
  const provider = useAuthStore((s) => s.providerProfile)
  const providerId = provider?.profile_id as string | undefined
  const [loading, setLoading] = useState(true)
  const [plans, setPlans] = useState<Plan[]>([])
  const [currentPlanId, setCurrentPlanId] = useState<number | null>(null)
  const [wallet, setWallet] = useState(0)
  const [discount, setDiscount] = useState(0)
  const [buying, setBuying] = useState<number | null>(null)
  const [boosts, setBoosts] = useState<BoostPrice[]>([])
  const [activeBoosts, setActiveBoosts] = useState<ActiveBoost[]>([])
  const [buyingBoost, setBuyingBoost] = useState<string | null>(null)
  const [rates, setRates] = useState<any>(null)

  const carregar = useCallback(async () => {
    if (!providerId) {
      setLoading(false)
      return
    }
    loadPlatformRates().then((value) => setRates(value))
    const [
      { data: planRows },
      { data: sub },
      { data: walletRow },
      { data: discountPct },
      { data: companyRow },
      { data: boostRows },
      { data: activeBoostRows },
    ] = await Promise.all([
      supabase.from('plans').select('*').eq('is_active', true).order('sort_order'),
      supabase.from('subscriptions').select('plan_id').eq('provider_id', providerId).eq('status', 'active').gt('ends_at', new Date().toISOString()).maybeSingle(),
      supabase.from('wallets').select('balance').eq('profile_id', providerId).maybeSingle(),
      supabase.rpc('provider_referral_discount_pct', { p_provider: providerId }),
      supabase.from('companies').select('id').eq('owner_id', providerId).maybeSingle(),
      supabase.from('boost_prices').select('type, days, price').order('type').order('days'),
      supabase.from('boosts').select('id, type, ends_at').eq('provider_id', providerId).gt('ends_at', new Date().toISOString()).order('ends_at', { ascending: false }),
    ])
    const companyOwner = Boolean(companyRow?.id)
    const plansList = ((planRows as Plan[]) || []).filter((plan) =>
      companyOwner ? plan.audience === 'company' : plan.audience !== 'company'
    )
    setPlans(plansList)
    setCurrentPlanId(sub?.plan_id || null)
    setWallet(Number(walletRow?.balance || 0))
    setDiscount(Number(discountPct || 0))
    setBoosts((boostRows as BoostPrice[]) || [])
    setActiveBoosts((activeBoostRows as ActiveBoost[]) || [])
    setLoading(false)
  }, [providerId])

  useEffect(() => {
    carregar()
  }, [carregar])

  const comprar = async (plan: Plan) => {
    if (!providerId) return
    const price = Number((Number(plan.price) * (1 - discount / 100)).toFixed(2))
    if (wallet < price) {
      Alert.alert(
        'Saldo insuficiente',
        `Precisas de MT ${price.toFixed(2)}. O teu saldo é MT ${wallet.toFixed(2)}.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Carregar saldo', onPress: () => router.push('/carregar') },
        ]
      )
      return
    }
    try {
      setBuying(plan.id)
      const { error } = await supabase.rpc('purchase_plan', { p_provider: providerId, p_plan: plan.id })
      if (error) throw error
      Alert.alert('Plano ativado', `O plano ${plan.name} está ativo por 30 dias.`)
      await carregar()
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Não foi possível ativar o plano.')
    } finally {
      setBuying(null)
    }
  }

  const comprarBoost = async (boost: BoostPrice) => {
    if (!providerId || !DIGITAL_PURCHASES_ENABLED) return
    const price = Number(boost.price)
    if (wallet < price) {
      Alert.alert(
        'Saldo insuficiente',
        `Precisas de MT ${price.toFixed(2)}. O teu saldo é MT ${wallet.toFixed(2)}.`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Carregar saldo', onPress: () => router.push('/carregar') },
        ]
      )
      return
    }
    try {
      setBuyingBoost(`${boost.type}-${boost.days}`)
      const { error } = await supabase.rpc('purchase_boost', {
        p_provider: providerId,
        p_type: boost.type,
        p_days: boost.days,
        p_category: null,
      })
      if (error) throw error
      Alert.alert('Destaque ativado', `O destaque ${boost.type === 'featured' ? 'na pesquisa' : 'de prioridade'} fica ativo por ${boost.days} dias.`)
      await carregar()
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Não foi possível ativar o destaque.')
    } finally {
      setBuyingBoost(null)
    }
  }

  const planPrice = (plan: Plan) => Number((Number(plan.price) * (1 - discount / 100)).toFixed(2))

  const priorityLabel = (plan: Plan) => {
    const mode = plan.priority_hours?.mode
    if (mode === 'always') return 'Primeiro em qualquer dia e hora'
    if (mode === 'weekend') {
      return `Primeiro aos fins de semana (${plan.priority_hours?.start || '08:00'}–${plan.priority_hours?.end || '20:00'})`
    }
    if (mode === 'weekdays') {
      return `Primeiro em dias úteis (${plan.priority_hours?.start || '08:00'}–${plan.priority_hours?.end || '18:00'})`
    }
    return 'Sem prioridade no despacho'
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backBtnText}>← Voltar</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Planos de pedidos</Text>
        <Text style={styles.sub}>Os planos dão-te prioridade na distribuição de pedidos de serviço na tua zona. São pagos com o saldo de operação, tal como a comissão dos serviços.</Text>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#F2C94C" />
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.walletCard}>
            <View>
              <Text style={styles.walletLabel}>SALDO DISPONÍVEL</Text>
              <Text style={styles.walletValue}>MT {wallet.toLocaleString('pt-MZ')}</Text>
              {discount > 0 && (
                <Text style={styles.discountText}>🎁 Desconto de {discount}% por indicações</Text>
              )}
            </View>
            <TouchableOpacity style={styles.topupBtn} onPress={() => router.push('/carregar')}>
              <Text style={styles.topupBtnText}>Carregar</Text>
            </TouchableOpacity>
          </View>

          {rates && (
            <View style={styles.ratesCard}>
              <Text style={styles.ratesTitle}>TAXAS E FUNCIONAMENTO</Text>
              <Text style={styles.ratesLine}>• Comissão da plataforma: {Math.round(Number(rates.commissionRate) * 100)}% do valor pago, retida no pagamento do serviço</Text>
              <Text style={styles.ratesLine}>• 11.º serviço do cliente recorrente: {rates.loyaltyDiscountPct}% de desconto</Text>
              <Text style={styles.ratesLine}>• O saldo de operação serve para planos, destaques e multas</Text>
              <TouchableOpacity onPress={() => router.push('/termos')}>
                <Text style={styles.ratesLink}>Ler termos completos →</Text>
              </TouchableOpacity>
            </View>
          )}

          {plans.map((plan) => {
            const active = currentPlanId === plan.id
            const price = planPrice(plan)
            return (
              <View key={plan.id} style={[styles.planCard, active && styles.planCardActive]}>
                <View style={styles.planHeader}>
                  <View>
                    <Text style={styles.planName}>{plan.name}</Text>
                    <Text style={styles.planPrice}>
                      {plan.price === 0 ? 'Grátis' : `MT ${price.toLocaleString('pt-MZ')}/mês`}
                    </Text>
                    {discount > 0 && plan.price > 0 && (
                      <Text style={styles.oldPrice}>antes MT {Number(plan.price).toLocaleString('pt-MZ')}</Text>
                    )}
                  </View>
                  {plan.badge ? <Text style={styles.planBadge}>{plan.badge}</Text> : null}
                </View>

                <Text style={styles.benefit}>• {priorityLabel(plan)}</Text>
                <Text style={styles.benefit}>
                  • {plan.recurring_visibility ? 'Prioridade para clientes recorrentes' : 'Sem prioridade para clientes recorrentes'}
                </Text>
                <Text style={styles.benefit}>• Bónus na ordem de distribuição de pedidos: +{Number(plan.rating_boost).toFixed(2)}</Text>

                {active ? (
                  <Text style={styles.activePlanText}>✓ Plano ativo</Text>
                ) : DIGITAL_PURCHASES_ENABLED ? (
                  <TouchableOpacity
                    style={styles.buyBtn}
                    onPress={() => comprar(plan)}
                    disabled={buying === plan.id}
                  >
                    <Text style={styles.buyBtnText}>
                      {buying === plan.id ? 'A ativar...' : 'Ativar plano'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )
          })}

          {boosts.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Destaques e prioridade extra</Text>
              {activeBoosts.length > 0 && (
                <View style={styles.trialCard}>
                  <Text style={styles.trialTitle}>DESTAQUES ATIVOS</Text>
                  {activeBoosts.map((b) => (
                    <Text key={b.id} style={styles.trialText}>
                      {b.type === 'featured' ? 'Destaque na pesquisa' : 'Prioridade na pesquisa'} até{' '}
                      {new Date(b.ends_at).toLocaleDateString('pt-MZ')}
                    </Text>
                  ))}
                </View>
              )}
              {boosts.map((boost) => {
                const key = `${boost.type}-${boost.days}`
                const isFeatured = boost.type === 'featured'
                return (
                  <View key={key} style={styles.planCard}>
                    <View style={styles.planHeader}>
                      <View>
                        <Text style={styles.planName}>
                          {isFeatured ? '⭐ Destaque na pesquisa' : '🚀 Prioridade na pesquisa'}
                        </Text>
                        <Text style={styles.planPrice}>
                          MT {Number(boost.price).toLocaleString('pt-MZ')} · {boost.days} dias
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.benefit}>
                      • {isFeatured
                        ? 'Aparece em destaque na pesquisa e na página inicial.'
                        : 'Aparece à frente dos outros mestres nos resultados de pesquisa.'}
                    </Text>
                    {DIGITAL_PURCHASES_ENABLED ? (
                      <TouchableOpacity
                        style={styles.buyBtn}
                        onPress={() => comprarBoost(boost)}
                        disabled={buyingBoost === key}
                      >
                        <Text style={styles.buyBtnText}>
                          {buyingBoost === key ? 'A ativar...' : 'Ativar destaque'}
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                )
              })}
            </>
          )}

          {!DIGITAL_PURCHASES_ENABLED && (
            <Text style={styles.footnote}>
              A ativação de planos e destaques está disponível na versão web.
            </Text>
          )}

          <Text style={styles.footnote}>
            A comissão de {Math.round(Number(rates?.commissionRate ?? 0.2) * 100)}% é retida no pagamento
            do serviço. O saldo de operação serve para planos, destaques e multas.
          </Text>

          {DIGITAL_PURCHASES_ENABLED && (
            <TouchableOpacity style={styles.affiliateLink} onPress={() => router.push('/afiliados')}>
              <Text style={styles.affiliateLinkText}>🤝 Traz 10 mestres e ganha desconto →</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F2D1A' },
  header: { paddingTop: 48, paddingBottom: 18, paddingHorizontal: 20, backgroundColor: 'rgba(0,0,0,0.2)' },
  backBtn: { marginBottom: 8 },
  backBtnText: { color: '#F2C94C', fontSize: 14, fontWeight: '800' },
  title: { color: '#F5F0E8', fontSize: 26, fontWeight: '900' },
  sub: { color: '#F2C94C', fontSize: 12, fontWeight: '600', marginTop: 2 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  walletCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  walletLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  walletValue: { color: '#F5F0E8', fontSize: 26, fontWeight: '900', marginTop: 2 },
  discountText: { color: '#4ADE80', fontSize: 11, fontWeight: '700', marginTop: 2 },
  topupBtn: { backgroundColor: '#F2C94C', borderRadius: 8, paddingHorizontal: 16, paddingVertical: 10 },
  topupBtnText: { color: '#1A1A2E', fontWeight: '900', fontSize: 13 },
  trialCard: { backgroundColor: 'rgba(74,222,128,0.1)', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: 'rgba(74,222,128,0.35)' },
  ratesCard: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 10, padding: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  ratesTitle: { color: '#F2C94C', fontSize: 10, fontWeight: '900', letterSpacing: 1, marginBottom: 6 },
  ratesLine: { color: '#CBD5E1', fontSize: 12, lineHeight: 18 },
  ratesLink: { color: '#4ADE80', fontSize: 12, fontWeight: '800', marginTop: 6 },
  trialTitle: { color: '#4ADE80', fontWeight: '900', fontSize: 11, letterSpacing: 1 },
  trialText: { color: '#BBF7D0', fontSize: 12, marginTop: 4 },
  planCard: { backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 12, padding: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  planCardActive: { borderColor: '#4ADE80', borderWidth: 2 },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 10 },
  planName: { color: '#F5F0E8', fontSize: 20, fontWeight: '900' },
  planPrice: { color: '#F2C94C', fontSize: 15, fontWeight: '900', marginTop: 2 },
  oldPrice: { color: '#94A3B8', fontSize: 11, textDecorationLine: 'line-through' },
  planBadge: { backgroundColor: 'rgba(242,201,76,0.18)', color: '#F2C94C', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, fontWeight: '900', fontSize: 10 },
  benefit: { color: '#CBD5E1', fontSize: 12, lineHeight: 19 },
  footnote: { color: '#94A3B8', fontSize: 11, lineHeight: 16, marginTop: 4 },
  buyBtn: { marginTop: 12, backgroundColor: '#4ADE80', borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  buyBtnActive: { backgroundColor: 'rgba(74,222,128,0.2)', borderWidth: 1, borderColor: '#4ADE80' },
  buyBtnText: { color: '#0F2D1A', fontWeight: '900', fontSize: 13, textTransform: 'uppercase' },
  activePlanText: { marginTop: 12, color: '#4ADE80', fontWeight: '900', fontSize: 13, textAlign: 'center' },
  sectionTitle: { color: '#F2C94C', fontSize: 12, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase', marginTop: 8 },
  affiliateLink: { marginTop: 8, paddingVertical: 12, alignItems: 'center' },
  affiliateLinkText: { color: '#F2C94C', fontWeight: '800', fontSize: 12 },
})
