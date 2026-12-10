import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';

export default function VerificacaoIndexScreen() {
  const router = useRouter();

  const steps = [
    { title: 'Fotografia do BI (frente e verso)', done: false, active: true },
    { title: 'Selfie', done: false },
    { title: 'Confirmar os dados do documento', done: false },
  ];

  return (
    <View style={styles.container}>
      <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/cadastro'))}>
        <Text style={styles.back}>← Voltar</Text>
      </TouchableOpacity>
      <Text style={styles.step}>PASSO 3 DE 3</Text>
      <Text style={styles.title}>Documentos</Text>
      <Text style={styles.subtitle}>
        Os documentos são obrigatórios para aceitar pedidos. Tem o teu BI à mão e procura um lugar com boa luz.
      </Text>

      <ScrollView style={styles.scrollView}>
        {steps.map((step, index) => (
          <View key={index} style={styles.stepRow}>
            <View style={[
              styles.stepBadge,
              step.done ? styles.bgGreen : step.active ? styles.bgBlue : styles.bgGray
            ]}>
              <Text style={styles.stepBadgeText}>{step.done ? '✓' : index + 1}</Text>
            </View>
            <Text style={[
              styles.stepText,
              step.active ? styles.stepTextActive : styles.stepTextInactive
            ]}>
              {step.title}
            </Text>
          </View>
        ))}
      </ScrollView>

      <TouchableOpacity 
        onPress={() => router.push('/verificacao/documento')}
        style={styles.submitBtn}
      >
        <Text style={styles.submitBtnText}>Começar Captura</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#fff',
    padding: 24,
    paddingTop: 56,
  },
  back: { color: '#2444C8', fontWeight: '800', fontSize: 14, marginBottom: 12 },
  step: { color: '#2444C8', fontSize: 11, fontWeight: '900', letterSpacing: 1 },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#111827',
    marginBottom: 8,
  },
  subtitle: {
    color: '#6B7280',
    marginBottom: 32,
  },
  scrollView: {
    flex: 1,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  stepBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 16,
  },
  bgGreen: {
    backgroundColor: '#22C55E',
  },
  bgBlue: {
    backgroundColor: '#2563EB',
  },
  bgGray: {
    backgroundColor: '#E5E7EB',
  },
  stepBadgeText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  stepText: {
    fontSize: 18,
  },
  stepTextActive: {
    fontWeight: 'bold',
    color: '#111827',
  },
  stepTextInactive: {
    color: '#6B7280',
  },
  submitBtn: {
    width: '100%',
    backgroundColor: '#2563EB',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitBtnText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 18,
  },
});
