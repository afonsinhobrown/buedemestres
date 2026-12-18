import { Platform } from 'react-native';
import { apiFetch } from './api';
import { prepareKycImage } from './kycImage';
import type { KycExtractedData } from './kycDraft';

async function appendImage(form: FormData, field: string, uri: string) {
  const prepared = await prepareKycImage(uri);
  if (Platform.OS === 'web') {
    const response = await fetch(prepared);
    const blob = await response.blob();
    (form as any).append(field, blob, `${field}.jpg`);
    return;
  }
  (form as any).append(field, {
    uri: prepared,
    name: `${field}.jpg`,
    type: 'image/jpeg',
  });
}

/** Pede ao servidor a leitura automática dos dados do BI (frente e verso). */
export async function readKycDocument(
  frontUri: string,
  backUri: string | null
): Promise<KycExtractedData> {
  const form = new FormData();
  await appendImage(form, 'front', frontUri);
  if (backUri) await appendImage(form, 'back', backUri);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await apiFetch('/api/kyc/ocr', {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    const json: any = await response.json().catch(() => ({}));
    if (!response.ok || !json?.ok) {
      throw new Error(json?.error || 'Não foi possível ler os dados do documento.');
    }
    const data = json.data || {};
    return {
      nome: String(data.nome || ''),
      numeroDoc: String(data.numeroDoc || ''),
      dataNascimento: String(data.dataNascimento || ''),
      dataValidade: String(data.dataValidade || ''),
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('A leitura demorou demasiado. Preenche os dados manualmente.');
    }
    if (/network request failed|failed to fetch/i.test(String(err?.message || ''))) {
      throw new Error('Sem ligação para ler o documento. Preenche os dados manualmente.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}
