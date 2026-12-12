import { useState } from 'react'
import { View, Text, StyleSheet, TextInput, TouchableOpacity, ScrollView, ActivityIndicator } from 'react-native'
import { useLocalSearchParams, router } from 'expo-router'
import { Alert } from '../../lib/alertCompat'
import { apiFetch } from '@/lib/api'

// Duas acções do mestre sobre um serviço:
//  - modo=desistir: "não vou fazer o serviço" (ex.: depois do diagnóstico)
//  - modo=reportar: denunciar o cliente (pagamento por fora, ausente, ...)

const TIPOS_REPORTE = [
  { key: 'off_platform_payment', label: '💸 Quis pagar fora da app', hint: 'Ao denunciar, a tua conta fica protegida. Quem paga ou recebe por fora é banido.' },
  { key: 'client_no_show', label: '🚪 Cliente ausente / não me deixou trabalhar', hint: '' },
  { key: 'client_refused_payment', label: '🙅 Recusou pagar pela app', hint: '' },
  { key: 'abuse', label: '⚠️ Comportamento abusivo', hint: 'Ameaças, insultos ou falta de respeito.' },
  { key: 'other', label: '📝 Outro problema', hint: '' },
] as const

export default function OcorrenciaScreen() {
  const params = useLocalSearchParams<{ jobId?: string; modo?: string; estado?: string; tipo?: string }>()
  const desistir = params.modo === 'desistir'
  const jaNoLocal = ['arrived', 'in_service', 'in_progress'].includes(String(params.estado || ''))
  const [tipo, setTipo] = useState<string>(
    TIPOS_REPORTE.some((t) => t.key === params.tipo) ? String(params.tipo) : 'off_platform_payment'
  )
  const [texto, setTexto] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<string | null>(null)

  const enviar = async () => {
    if (texto.trim().length < 10) {
      Alert.alert('Descrição', 'Explica a situação com pelo menos 10 caracteres.')
      return
    }
    setEnviando(true)
    try {
      const res = await apiFetch(desistir ? '/api/jobs/withdraw' : '/api/reports/incident', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          desistir
            ? { jobId: params.jobId, reason: texto.trim() }
            : { jobId: params.jobId, kind: tipo, description: texto.trim() }
        ),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Não foi possível enviar.')

      if (desistir) {
        setResultado(
          data.outcome === 'refunded'
            ? 'O serviço foi cancelado e o cliente recebe o valor de volta. Foi aplicada a multa por desistência.'
            : `O pagamento ficou retido e a equipa de apoio vai decidir (ticket #${data.ticket ?? '—'}). Normalmente recebes a deslocação/diagnóstico e o resto volta ao cliente.`
        )
      } else {
        setResultado(`Denúncia registada (ticket #${data.ticket ?? '—'}). A equipa de apoio vai analisar.`)
      }
    } catch (err: any) {
      Alert.alert('Erro', err.message || 'Falha ao enviar.')
    } finally {
      setEnviando(false)
    }
  }

  const confirmar = () => {
    if (!desistir) return void enviar()
    Alert.alert(
      'Não vais fazer o serviço?',
      jaNoLocal
        ? 'O pagamento fica retido e a equipa decide quanto recebes pela deslocação/diagnóstico. Conta para a tua fiabilidade.'
        : 'O cliente recebe tudo de volta e é-te aplicada a multa por desistência.',
      [
        { text: 'Voltar', style: 'cancel' },
        { text: 'Confirmar', style: 'destructive', onPress: () => void enviar() },
      ]
    )
  }

  if (resultado) {
    return (
      <View style={[styles.container, { justifyContent: 'center' }]}>
        <Text style={{ fontSize: 44, textAlign: 'center' }}>{desistir ? '📋' : '🛡️'}</Text>
        <Text style={styles.titulo}>{desistir ? 'Informação enviada' : 'Denúncia registada'}</Text>
        <Text style={styles.texto}>{resultado}</Text>
        <TouchableOpacity style={styles.btn} onPress={() => router.replace('/trabalhos')}>
          <Text style={styles.btnText}>Voltar aos trabalhos</Text>
        </TouchableOpacity>
      </View>
    )
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: '#0F2D1A' }} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/trabalhos'))}>
        <Text style={styles.voltar}>← Voltar</Text>
      </TouchableOpacity>

      <Text style={styles.titulo}>{desistir ? 'Não vou fazer o serviço' : 'Reportar problema com o cliente'}</Text>

      {desistir ? (
        <View style={styles.aviso}>
          <Text style={styles.avisoTexto}>
            {jaNoLocal
              ? 'Já estiveste no local: o pagamento fica retido e a equipa de apoio decide. Normalmente recebes a deslocação/diagnóstico e o resto volta ao cliente.'
              : 'Ainda não chegaste ao cliente: ele recebe tudo de volta e é-te aplicada a multa por desistência.'}
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.aviso}>
            <Text style={styles.avisoTexto}>
              Recebe sempre pela app. Pagamentos por fora levam ao banimento das duas contas.
            </Text>
          </View>
          {TIPOS_REPORTE.map((t) => {
            const ativo = tipo === t.key
            return (
              <TouchableOpacity key={t.key} onPress={() => setTipo(t.key)} style={[styles.tipo, ativo && styles.tipoAtivo]}>
                <Text style={[styles.tipoTexto, ativo && { color: '#0F2D1A' }]}>{t.label}</Text>
                {ativo && t.hint ? <Text style={styles.tipoHint}>{t.hint}</Text> : null}
              </TouchableOpacity>
            )
          })}
        </>
      )}

      <Text style={styles.label}>{desistir ? 'Porque não vais fazer o serviço?' : 'Descreve a situação'}</Text>
      <TextInput
        style={styles.input}
        multiline
        value={texto}
        onChangeText={setTexto}
        placeholder={desistir ? 'Ex.: a avaria é no motor e eu só trabalho com electricidade.' : 'O que aconteceu, a que horas, o que o cliente disse...'}
        placeholderTextColor="#94A3B8"
      />

      <TouchableOpacity
        style={[styles.btn, desistir && { backgroundColor: '#DC2626', borderColor: '#F87171' }, enviando && { opacity: 0.6 }]}
        onPress={confirmar}
        disabled={enviando}
      >
        {enviando ? <ActivityIndicator color="#fff" /> : (
          <Text style={[styles.btnText, desistir && { color: '#fff' }]}>{desistir ? 'Confirmar desistência' : 'Enviar denúncia'}</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 20, paddingTop: 44, backgroundColor: '#0F2D1A' },
  voltar: { color: '#F2C94C', fontWeight: '800', marginBottom: 12 },
  titulo: { color: '#fff', fontSize: 20, fontWeight: '900', marginBottom: 12, textAlign: 'left' },
  texto: { color: '#E2E8F0', fontSize: 14, lineHeight: 20, marginVertical: 12, textAlign: 'center' },
  aviso: { backgroundColor: 'rgba(242,201,76,0.15)', borderColor: '#F2C94C', borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 12 },
  avisoTexto: { color: '#F2C94C', fontSize: 12, fontWeight: '700', lineHeight: 17 },
  tipo: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', borderRadius: 10, padding: 12, marginBottom: 8 },
  tipoAtivo: { backgroundColor: '#F2C94C', borderColor: '#F2C94C' },
  tipoTexto: { color: '#fff', fontWeight: '800', fontSize: 13 },
  tipoHint: { color: '#0F2D1A', fontSize: 11, marginTop: 4, lineHeight: 15 },
  label: { color: '#CBD5E1', fontSize: 12, fontWeight: '800', marginTop: 8, marginBottom: 6 },
  input: { minHeight: 110, textAlignVertical: 'top', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', color: '#fff', padding: 12 },
  btn: { marginTop: 16, backgroundColor: '#F2C94C', borderColor: '#F2C94C', borderWidth: 1.5, borderRadius: 10, paddingVertical: 14, alignItems: 'center' },
  btnText: { color: '#0F2D1A', fontWeight: '900', fontSize: 14 },
})
