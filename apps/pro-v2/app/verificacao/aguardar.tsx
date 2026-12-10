import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { Alert } from '../../lib/alertCompat';
import { useAuthStore } from '../../lib/useAuthStore';

export default function AguardarRevisaoScreen() {
  const router = useRouter();
  const signOut = useAuthStore((s) => s.signOut);

  function sair() {
    Alert.alert('Terminar sessão', 'Queres sair da tua conta de mestre?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', style: 'destructive', onPress: () => signOut() },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.iconCircle}>
        <Text style={styles.iconText}>⏳</Text>
      </View>
      
      <Text style={styles.title}>
        Dados em Revisão
      </Text>
      
      <Text style={styles.subtitle}>
        A nossa equipa está a analisar a tua submissão. Este processo costuma demorar até 24 horas úteis.
        Com os documentos enviados, o teu cadastro fica completo e já podes aceitar pedidos.
        Se a equipa encontrar algum problema, avisamos-te para enviares de novo.
      </Text>

      <TouchableOpacity
        onPress={() => router.replace('/cadastro')}
        style={styles.btnHome}
      >
        <Text style={styles.btnHomeText}>Ver o meu cadastro</Text>
      </TouchableOpacity>

      <TouchableOpacity onPress={sair} style={styles.btnSair}>
        <Text style={styles.btnSairText}>Sair da conta</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    backgroundColor: '#fff',
    padding: 24,
    paddingBottom: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconCircle: {
    width: 96,
    height: 96,
    backgroundColor: '#EFF6FF',
    borderRadius: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  iconText: {
    fontSize: 36,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#111827',
    marginBottom: 16,
    textAlign: 'center',
  },
  subtitle: {
    color: '#6B7280',
    textAlign: 'center',
    fontSize: 18,
    marginBottom: 32,
    lineHeight: 26,
  },
  btnHome: {
    width: '100%',
    backgroundColor: '#111827',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnHomeText: {
    color: '#fff',
    fontWeight: 'bold',
    fontSize: 18,
  },
  btnSair: {
    width: '100%',
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  btnSairText: {
    color: '#6B7280',
    fontWeight: 'bold',
    fontSize: 15,
  },
});
