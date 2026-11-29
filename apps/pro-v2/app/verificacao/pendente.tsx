import { useRouter } from 'expo-router'
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { Alert } from '../../lib/alertCompat'
import { useAuthStore } from '../../lib/useAuthStore'
import { dismissKycReminder } from '../../lib/kycReminder'

export default function VerificacaoPendenteScreen() {
  const router = useRouter()
  const providerProfile = useAuthStore((s) => s.providerProfile)
  const signOut = useAuthStore((s) => s.signOut)
  const until = providerProfile?.temporary_access_until
    ? new Date(providerProfile.temporary_access_until).toLocaleDateString('pt-MZ')
    : '31/12/2026'

  function completarDepois() {
    dismissKycReminder()
    router.replace('/')
  }

  function sair() {
    Alert.alert('Terminar sessão', 'Queres sair da tua conta de mestre?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', style: 'destructive', onPress: () => signOut() },
    ])
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.iconCircle}>
        <Text style={styles.icon}>🛡️</Text>
      </View>

      <Text style={styles.title}>Completa os teus documentos</Text>
      <Text style={styles.subtitle}>
        O teu cadastro está activo até 31 de dezembro de 2026. Para continuares a receber pedidos
        depois dessa data, envia a fotografia do documento e a selfie.
      </Text>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Faltam estes passos</Text>
        <Text style={styles.step}>1. Fotografar o BI (frente e verso)</Text>
        <Text style={styles.step}>2. Tirar a selfie de prova de vida</Text>
        <Text style={styles.step}>3. Confirmar os dados e submeter</Text>
      </View>

      <Text style={styles.deadline}>Acesso temporário até {until}</Text>

      <TouchableOpacity style={styles.primary} onPress={() => router.push('/verificacao')}>
        <Text style={styles.primaryText}>Completar agora</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.secondary} onPress={completarDepois}>
        <Text style={styles.secondaryText}>Completar depois</Text>
      </TouchableOpacity>

      <TouchableOpacity style={styles.exit} onPress={sair}>
        <Text style={styles.exitText}>Sair da conta</Text>
      </TouchableOpacity>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#F7F8FA',
    padding: 24,
    justifyContent: 'center',
  },
  iconCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#E8F0FE',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    marginBottom: 20,
  },
  icon: { fontSize: 32 },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#111827',
    textAlign: 'center',
    marginBottom: 10,
  },
  subtitle: {
    fontSize: 15,
    color: '#6B7280',
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  card: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E5E7EB',
    borderRadius: 14,
    padding: 18,
    marginBottom: 16,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#111827',
    marginBottom: 12,
  },
  step: { fontSize: 14, color: '#374151', marginBottom: 8 },
  deadline: {
    fontSize: 13,
    color: '#92400E',
    textAlign: 'center',
    marginBottom: 24,
  },
  primary: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginBottom: 12,
  },
  primaryText: { color: '#fff', fontWeight: 'bold', fontSize: 16 },
  secondary: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    paddingVertical: 16,
    alignItems: 'center',
  },
  secondaryText: { color: '#374151', fontWeight: 'bold', fontSize: 16 },
  exit: { marginTop: 18, paddingVertical: 10, alignItems: 'center' },
  exitText: { color: '#6B7280', fontWeight: 'bold', fontSize: 14 },
})
