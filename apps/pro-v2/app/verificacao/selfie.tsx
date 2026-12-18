import { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator } from 'react-native';
import { Alert } from '../../lib/alertCompat';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { updateKycDraft } from '../../lib/kycDraft';

export default function VerificacaoSelfieScreen() {
  const router = useRouter();
  const [permission, requestPermission] = useCameraPermissions();
  const [saving, setSaving] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const cameraRef = useRef<CameraView>(null);

  if (!permission) return <View style={styles.container} />;

  async function pickFromGallery() {
    if (saving) return;
    try {
      setSaving(true);
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permissão necessária', 'Permite o acesso à galeria para escolher a selfie.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [3, 4],
        quality: 0.7,
      });
      if (result.canceled) return;
      const uri = result.assets?.[0]?.uri;
      if (!uri) throw new Error('Não foi possível obter a imagem.');
      updateKycDraft({ selfieUri: uri });
      router.push('/verificacao/confirmar-dados');
    } catch (err: any) {
      Alert.alert('Erro', err?.message || 'Não foi possível escolher a imagem.');
    } finally {
      setSaving(false);
    }
  }

  if (!permission.granted) {
    return (
      <View style={[styles.container, styles.centerContent]}>
        <Text style={styles.permissionText}>Precisamos da câmara frontal para a selfie.</Text>
        <TouchableOpacity onPress={requestPermission} style={styles.btnPermissao}>
          <Text style={styles.btnPermissaoText}>Dar Permissão</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={pickFromGallery} style={styles.btnSecundario} disabled={saving}>
          <Text style={styles.btnSecundarioText}>Escolher da galeria</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const takeSelfie = async () => {
    if (!cameraRef.current || saving || !cameraReady) return;
    try {
      setSaving(true);
      // Sem processamento pesado no momento do disparo: a compressão é feita no envio.
      const photo = await cameraRef.current.takePictureAsync({ skipProcessing: true });
      if (!photo?.uri) throw new Error('Não foi possível capturar a selfie.');
      updateKycDraft({ selfieUri: photo.uri });
      router.push('/verificacao/confirmar-dados');
    } catch (err: any) {
      Alert.alert('Erro', err?.message || 'Não foi possível capturar a selfie. Tenta novamente ou escolhe da galeria.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing="front"
        onCameraReady={() => setCameraReady(true)}
        onMountError={(e: any) => setCameraError(e?.message || 'Não foi possível iniciar a câmara.')}
      >
        <View style={styles.topOverlay}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
            <Text style={styles.backButtonText}>← Voltar</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Prova de Vida</Text>
          <Text style={styles.subtitle}>
            Posicione o seu rosto dentro da oval e olhe directamente para a câmara.
          </Text>
          {cameraError ? <Text style={styles.errorText}>{cameraError}</Text> : null}
          {!cameraReady && !cameraError ? <Text style={styles.hintText}>A iniciar câmara...</Text> : null}
        </View>

        <View style={styles.maskContainer}>
          <View style={styles.ovalMask} />
        </View>

        <View style={styles.bottomOverlay}>
          <TouchableOpacity
            onPress={takeSelfie}
            disabled={saving || !cameraReady}
            style={[styles.captureBtn, (!cameraReady || saving) && styles.captureBtnDisabled]}
          >
            {saving ? <ActivityIndicator color="#2563EB" /> : null}
          </TouchableOpacity>
          <TouchableOpacity onPress={pickFromGallery} disabled={saving} style={styles.galleryLink}>
            <Text style={styles.galleryLinkText}>Escolher da galeria</Text>
          </TouchableOpacity>
        </View>
      </CameraView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  centerContent: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#fff',
  },
  permissionText: {
    textAlign: 'center',
    fontSize: 18,
    marginBottom: 16,
  },
  btnPermissao: {
    backgroundColor: '#2563EB',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 12,
  },
  btnPermissaoText: {
    color: '#fff',
    fontWeight: 'bold',
  },
  btnSecundario: {
    marginTop: 16,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  btnSecundarioText: {
    color: '#2563EB',
    fontWeight: '600',
  },
  topOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingTop: 48,
    paddingHorizontal: 16,
  },
  backButton: {
    marginBottom: 32,
  },
  backButtonText: {
    color: '#fff',
    fontSize: 18,
  },
  title: {
    color: '#fff',
    fontSize: 24,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 8,
  },
  subtitle: {
    color: 'rgba(255,255,255,0.8)',
    textAlign: 'center',
    paddingHorizontal: 16,
  },
  errorText: {
    color: '#FCA5A5',
    textAlign: 'center',
    marginTop: 12,
    paddingHorizontal: 16,
  },
  hintText: {
    color: 'rgba(255,255,255,0.7)',
    textAlign: 'center',
    marginTop: 12,
  },
  maskContainer: {
    flex: 2,
    justifyContent: 'center',
    alignItems: 'center',
  },
  ovalMask: {
    width: 256,
    height: 320,
    borderWidth: 4,
    borderColor: '#4ADE80',
    borderRadius: 100,
    backgroundColor: 'transparent',
  },
  bottomOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingBottom: 40,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  captureBtn: {
    width: 80,
    height: 80,
    backgroundColor: '#fff',
    borderRadius: 40,
    borderWidth: 4,
    borderColor: '#D1D5DB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureBtnDisabled: {
    opacity: 0.5,
  },
  galleryLink: {
    marginTop: 16,
    paddingVertical: 8,
  },
  galleryLinkText: {
    color: '#fff',
    textDecorationLine: 'underline',
  },
});

