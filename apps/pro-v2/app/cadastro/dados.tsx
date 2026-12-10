import { useEffect, useMemo, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  ActivityIndicator,
} from 'react-native'
import { router } from 'expo-router'
import { Alert } from '../../lib/alertCompat'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../lib/useAuthStore'
import { normalizarTelemovel } from '../../lib/loginIdentity'
import { Button } from '../../components/v2'
import { colors, radius } from '../../lib/theme'

type Province = { id: number; name: string }
type District = { id: number; name: string; province_id: number }

export default function CadastroDadosScreen() {
  const user = useAuthStore((s) => s.user)
  const loadProfile = useAuthStore((s) => s.loadProfile)

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [phoneLocked, setPhoneLocked] = useState(false)
  const [provinces, setProvinces] = useState<Province[]>([])
  const [districts, setDistricts] = useState<District[]>([])
  const [provinceId, setProvinceId] = useState<number | null>(null)
  const [districtId, setDistrictId] = useState<number | null>(null)

  useEffect(() => {
    if (!user?.id) return
    ;(async () => {
      const [{ data: prof }, { data: provs }, { data: dists }] = await Promise.all([
        supabase.from('profiles').select('full_name, phone, district_id').eq('id', user.id).maybeSingle(),
        supabase.from('provinces').select('id, name').order('name'),
        supabase.from('districts').select('id, name, province_id').order('name'),
      ])
      setProvinces((provs as Province[]) || [])
      setDistricts((dists as District[]) || [])

      const nome = String(prof?.full_name || '')
      // O nome por defeito é o telemóvel ou o início do e-mail: não o mostramos.
      if (nome && !/^[+0-9 ]+$/.test(nome) && nome.includes(' ')) setFullName(nome)
      if (prof?.phone) {
        setPhone(String(prof.phone))
        setPhoneLocked(true)
      }
      if (prof?.district_id) {
        const d = ((dists as District[]) || []).find((x) => x.id === prof.district_id)
        if (d) {
          setProvinceId(d.province_id)
          setDistrictId(d.id)
        }
      }
      setLoading(false)
    })()
  }, [user?.id])

  const districtsOfProvince = useMemo(
    () => districts.filter((d) => d.province_id === provinceId),
    [districts, provinceId]
  )

  const guardar = async () => {
    const nome = fullName.trim().replace(/\s+/g, ' ')
    if (nome.length < 5 || !nome.includes(' ')) {
      Alert.alert('Nome completo', 'Escreve o teu nome e apelido, como no BI.')
      return
    }
    let telefone: string | null = null
    if (!phoneLocked) {
      telefone = normalizarTelemovel(phone)
      if (!telefone) {
        Alert.alert('Telemóvel', 'Indica um número válido: +258 8X XXX XXXX.')
        return
      }
    }
    if (!districtId) {
      Alert.alert('Onde trabalhas', 'Escolhe a província e o distrito.')
      return
    }

    try {
      setSaving(true)
      const { error } = await supabase.rpc('provider_save_personal_data', {
        p_full_name: nome,
        p_district_id: districtId,
        p_phone: telefone,
      })
      if (error) throw error
      await loadProfile().catch(() => {})
      router.replace('/cadastro/servicos')
    } catch (err: any) {
      const msg = String(err?.message || '')
      Alert.alert(
        'Não foi possível guardar',
        msg.includes('duplicate') || msg.includes('unique')
          ? 'Este telemóvel já está associado a outra conta.'
          : msg || 'Tenta novamente.'
      )
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.blue} />
      </View>
    )
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/cadastro'))}>
        <Text style={styles.back}>← Voltar</Text>
      </TouchableOpacity>
      <Text style={styles.step}>PASSO 1 DE 3</Text>
      <Text style={styles.title}>Dados pessoais</Text>
      <Text style={styles.sub}>Usa os mesmos dados do teu BI. A equipa confirma-os com os documentos.</Text>

      <Text style={styles.label}>NOME COMPLETO</Text>
      <TextInput
        style={styles.input}
        value={fullName}
        onChangeText={setFullName}
        placeholder="Ex: João Carlos Macuácua"
        placeholderTextColor="#94A3B8"
        autoCapitalize="words"
      />

      <Text style={styles.label}>TELEMÓVEL</Text>
      <TextInput
        style={[styles.input, phoneLocked && styles.inputLocked]}
        value={phone}
        onChangeText={setPhone}
        editable={!phoneLocked}
        placeholder="+258 84 000 0000"
        placeholderTextColor="#94A3B8"
        keyboardType="phone-pad"
      />
      {phoneLocked ? (
        <Text style={styles.hint}>Para mudar o telemóvel, fala com o suporte.</Text>
      ) : null}

      <Text style={styles.label}>PROVÍNCIA</Text>
      <View style={styles.chips}>
        {provinces.map((p) => (
          <TouchableOpacity
            key={p.id}
            style={[styles.chip, provinceId === p.id && styles.chipActive]}
            onPress={() => {
              setProvinceId(p.id)
              setDistrictId(null)
            }}
          >
            <Text style={[styles.chipText, provinceId === p.id && styles.chipTextActive]}>{p.name}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {provinceId ? (
        <>
          <Text style={styles.label}>DISTRITO ONDE TRABALHAS</Text>
          <View style={styles.chips}>
            {districtsOfProvince.map((d) => (
              <TouchableOpacity
                key={d.id}
                style={[styles.chip, districtId === d.id && styles.chipActive]}
                onPress={() => setDistrictId(d.id)}
              >
                <Text style={[styles.chipText, districtId === d.id && styles.chipTextActive]}>{d.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      ) : null}

      <Button
        label={saving ? 'A guardar...' : 'Guardar e continuar'}
        onPress={guardar}
        disabled={saving}
        style={{ marginTop: 24 }}
      />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.paper },
  content: { padding: 20, paddingTop: 56, paddingBottom: 40 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.paper },
  back: { color: colors.blue, fontWeight: '800', fontSize: 14, marginBottom: 12 },
  step: { color: colors.blue, fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  title: { color: colors.ink, fontSize: 26, fontWeight: '900', marginTop: 4, marginBottom: 6 },
  sub: { color: colors.muted, fontSize: 14, lineHeight: 20, marginBottom: 10 },
  label: { color: colors.navy, fontSize: 11, fontWeight: '900', letterSpacing: 1, marginTop: 16, marginBottom: 6 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.sm,
    color: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  inputLocked: { backgroundColor: colors.paper, color: colors.muted },
  hint: { color: colors.muted, fontSize: 12, marginTop: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radius.pill,
    paddingVertical: 8,
    paddingHorizontal: 14,
  },
  chipActive: { backgroundColor: colors.blue, borderColor: colors.blue },
  chipText: { color: colors.ink, fontWeight: '700', fontSize: 13 },
  chipTextActive: { color: colors.white },
})
