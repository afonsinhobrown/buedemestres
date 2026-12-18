import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Alert } from '../../lib/alertCompat';
import { supabase } from '../../lib/supabase';
import { getKycDraft, resetKycDraft, updateKycDraft } from '../../lib/kycDraft';
import { readKycDocument } from '../../lib/kycOcr';
import { uploadKycPhoto } from '../../lib/kycUpload';
import { clearKycImageCache } from '../../lib/kycImage';

function parseDate(value: string): string | null {
  const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export default function ConfirmarDadosScreen() {
  const router = useRouter();
  const initialDraft = useRef(getKycDraft()).current;
  const [submitting, setSubmitting] = useState(false);
  const [reading, setReading] = useState(
    () => !initialDraft.extracted && Boolean(initialDraft.frontUri)
  );
  const [readError, setReadError] = useState<string | null>(null);

  const [data, setData] = useState(() => ({
    nome: initialDraft.extracted?.nome || '',
    numeroDoc: initialDraft.extracted?.numeroDoc || '',
    dataNascimento: initialDraft.extracted?.dataNascimento || '',
    dataValidade: initialDraft.extracted?.dataValidade || '',
  }));

  const runRead = useCallback(async () => {
    if (!initialDraft.frontUri) return;
    setReading(true);
    setReadError(null);
    try {
      const result = await readKycDocument(initialDraft.frontUri, initialDraft.backUri);
      updateKycDraft({ extracted: result });
      setData((prev) => ({
        nome: prev.nome || result.nome,
        numeroDoc: prev.numeroDoc || result.numeroDoc,
        dataNascimento: prev.dataNascimento || result.dataNascimento,
        dataValidade: prev.dataValidade || result.dataValidade,
      }));
      if (
        !result.nome &&
        !result.numeroDoc &&
        !result.dataNascimento &&
        !result.dataValidade
      ) {
        setReadError('Não conseguimos ler os dados do documento. Preenche manualmente.');
      }
    } catch (err: any) {
      setReadError(
        err?.message || 'Não foi possível ler os dados automaticamente. Preenche manualmente.'
      );
    } finally {
      setReading(false);
    }
  }, [initialDraft]);

  useEffect(() => {
    if (!initialDraft.extracted && initialDraft.frontUri) {
      runRead();
    }
  }, [initialDraft, runRead]);

  const hasData = Boolean(
    data.nome || data.numeroDoc || data.dataNascimento || data.dataValidade
  );

  const submeter = async () => {
    const draft = getKycDraft();
    if (!draft.frontUri || !draft.selfieUri) {
      Alert.alert(
        'Faltam fotografias',
        'Repete a captura do documento e da selfie antes de submeter.'
      );
      router.replace('/verificacao/documento');
      return;
    }
    const numeroDoc = data.numeroDoc.trim();
    if (!numeroDoc) {
      Alert.alert('Dados incompletos', 'Indica o número do documento.');
      return;
    }
    const nascimento = data.dataNascimento.trim();
    if (nascimento && !parseDate(nascimento)) {
      Alert.alert('Data inválida', 'Usa o formato DD/MM/AAAA para a data de nascimento.');
      return;
    }
    const validade = data.dataValidade.trim();
    const expiresOn = validade ? parseDate(validade) : null;
    if (validade && !expiresOn) {
      Alert.alert('Data inválida', 'Usa o formato DD/MM/AAAA para a data de validade.');
      return;
    }

    try {
      setSubmitting(true);
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user?.id) throw new Error('Sessão expirada. Entra novamente.');

      const [frontPath, backPath, selfiePath] = await Promise.all([
        uploadKycPhoto(user.id, draft.frontUri, 'frente'),
        draft.backUri
          ? uploadKycPhoto(user.id, draft.backUri, 'verso')
          : Promise.resolve(null),
        uploadKycPhoto(user.id, draft.selfieUri, 'selfie'),
      ]);

      const { error: insertError } = await supabase.from('verification_documents').insert({
        provider_id: user.id,
        doc_type: 'bi',
        doc_number: numeroDoc,
        front_path: frontPath,
        back_path: backPath,
        selfie_path: selfiePath,
        expires_on: expiresOn,
        status: 'pending',
        stage: 'manual_review',
        ocr_data: {
          nome: data.nome.trim() || null,
          data_nascimento: nascimento || null,
          data_validade: validade || null,
        },
      });
      if (insertError) throw insertError;

      // Durante o piloto, enviar documentos não altera o acesso do mestre.

      clearKycImageCache();
      resetKycDraft();
      router.replace('/verificacao/aguardar');
    } catch (err: any) {
      const message = String(err?.message || '');
      if (/network request failed|failed to fetch/i.test(message)) {
        Alert.alert(
          'Sem ligação',
          'Não foi possível enviar os documentos. Verifica a tua ligação à internet e tenta novamente.'
        );
      } else {
        Alert.alert(
          'Erro ao submeter',
          message || 'Não foi possível enviar os documentos.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Confirmar Dados</Text>
      <Text style={styles.subtitle}>
        Lemos os dados automaticamente da fotografia do BI. Confirma ou corrige e submete.
      </Text>

      {reading ? (
        <View style={[styles.notice, styles.noticeInfo]}>
          <ActivityIndicator size="small" color="#1D4ED8" />
          <Text style={styles.noticeText}>A ler os dados da imagem do documento...</Text>
        </View>
      ) : readError ? (
        <View style={[styles.notice, styles.noticeWarn]}>
          <Text style={styles.noticeText}>{readError}</Text>
          <TouchableOpacity onPress={runRead} disabled={reading} style={styles.retryBtn}>
            <Text style={styles.retryText}>Tentar novamente</Text>
          </TouchableOpacity>
        </View>
      ) : hasData ? (
        <View style={[styles.notice, styles.noticeOk]}>
          <Text style={styles.noticeText}>
            Dados preenchidos automaticamente a partir da imagem. Confirma ou corrige.
          </Text>
        </View>
      ) : null}

      <ScrollView style={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.field}>
          <Text style={styles.label}>Nome Completo</Text>
          <TextInput
            style={styles.input}
            value={data.nome}
            autoCapitalize="words"
            onChangeText={(t) => setData((prev) => ({ ...prev, nome: t }))}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Nº do Documento</Text>
          <TextInput
            style={styles.input}
            value={data.numeroDoc}
            autoCapitalize="characters"
            onChangeText={(t) => setData((prev) => ({ ...prev, numeroDoc: t }))}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Data de Nascimento</Text>
          <TextInput
            style={styles.input}
            placeholder="DD/MM/AAAA"
            value={data.dataNascimento}
            onChangeText={(t) => setData((prev) => ({ ...prev, dataNascimento: t }))}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>Data de Validade</Text>
          <TextInput
            style={styles.input}
            placeholder="DD/MM/AAAA"
            value={data.dataValidade}
            onChangeText={(t) => setData((prev) => ({ ...prev, dataValidade: t }))}
          />
        </View>
      </ScrollView>

      <TouchableOpacity
        style={[styles.submitBtn, (submitting || reading) && styles.submitBtnDisabled]}
        onPress={submeter}
        disabled={submitting || reading}
      >
        {submitting ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.submitText}>
            {reading ? 'A ler dados...' : 'Submeter Verificação'}
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', padding: 24 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#111827', marginBottom: 8 },
  subtitle: { color: '#6B7280', marginBottom: 16 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 16,
  },
  noticeInfo: { backgroundColor: '#EFF6FF' },
  noticeOk: { backgroundColor: '#ECFDF5' },
  noticeWarn: { backgroundColor: '#FFFBEB' },
  noticeText: { color: '#374151', fontSize: 13, flexShrink: 1, lineHeight: 18 },
  retryBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#F59E0B',
  },
  retryText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  scroll: { flex: 1 },
  field: { marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', color: '#4B5563', marginBottom: 4 },
  input: {
    backgroundColor: '#F9FAFB',
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    color: '#111827',
  },
  submitBtn: {
    width: '100%',
    backgroundColor: '#2563EB',
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  submitBtnDisabled: { opacity: 0.6 },
  submitText: { color: '#fff', fontWeight: 'bold', fontSize: 18 },
});
