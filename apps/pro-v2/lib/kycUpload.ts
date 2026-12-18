import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system';
import { supabase } from './supabase';
import { prepareKycImage } from './kycImage';

const B64_LOOKUP = (() => {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < chars.length; i++) table[chars.charCodeAt(i)] = i;
  return table;
})();

function base64ToUint8Array(input: string): Uint8Array {
  let base64 = input.replace(/^data:[^,]*,/, '').replace(/\s/g, '');
  while (base64.length % 4 !== 0) base64 += '=';
  const len = base64.length;
  let padding = 0;
  if (base64[len - 1] === '=') padding++;
  if (base64[len - 2] === '=') padding++;
  const bytes = new Uint8Array((len / 4) * 3 - padding);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const c1 = B64_LOOKUP[base64.charCodeAt(i)] ?? -1;
    const c2 = B64_LOOKUP[base64.charCodeAt(i + 1)] ?? -1;
    const c3 = base64[i + 2] === '=' ? -1 : B64_LOOKUP[base64.charCodeAt(i + 2)] ?? -1;
    const c4 = base64[i + 3] === '=' ? -1 : B64_LOOKUP[base64.charCodeAt(i + 3)] ?? -1;
    if (c1 < 0 || c2 < 0) continue;
    const n = (c1 << 18) | (c2 << 12) | ((c3 < 0 ? 0 : c3) << 6) | (c4 < 0 ? 0 : c4);
    if (p < bytes.length) bytes[p++] = (n >> 16) & 255;
    if (c3 >= 0 && p < bytes.length) bytes[p++] = (n >> 8) & 255;
    if (c4 >= 0 && p < bytes.length) bytes[p++] = n & 255;
  }
  return bytes;
}

async function readImageAsArrayBuffer(uri: string): Promise<ArrayBuffer> {
  if (Platform.OS === 'web') {
    const response = await fetch(uri);
    const blob = await response.blob();
    return await blob.arrayBuffer();
  }
  const base64 = await FileSystem.readAsStringAsync(uri, {
    encoding: FileSystem.EncodingType.Base64,
  });
  const bytes = base64ToUint8Array(base64);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Envia uma fotografia para o bucket privado de verificação.
 * Em React Native não se pode usar fetch(file://) nem Blob/FormData do Supabase:
 * o ficheiro é lido em base64 e enviado como ArrayBuffer.
 */
export async function uploadKycPhoto(userId: string, uri: string, suffix: string): Promise<string> {
  const prepared = await prepareKycImage(uri);
  const body = await readImageAsArrayBuffer(prepared);
  const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${suffix}.jpg`;
  const { error } = await supabase.storage
    .from('verification-documents')
    .upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message || 'Não foi possível enviar a fotografia.');
  return path;
}
