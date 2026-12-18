import { Image } from 'react-native';
import * as ImageManipulator from 'expo-image-manipulator';

const cache = new Map<string, string>();
const MAX_WIDTH = 1400;

function getImageSize(uri: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value: { width: number; height: number } | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(null), 1500);
    try {
      Image.getSize(
        uri,
        (width, height) => finish({ width, height }),
        () => finish(null)
      );
    } catch {
      finish(null);
    }
  });
}

/**
 * Reduz e comprime a imagem antes de a enviar para OCR/upload.
 * Evita ficheiros enormes das câmaras dos telemóveis e acelera o envio.
 */
export async function prepareKycImage(uri: string, maxWidth = MAX_WIDTH): Promise<string> {
  if (!uri) return uri;
  const key = `${maxWidth}|${uri}`;
  const cached = cache.get(key);
  if (cached) return cached;

  try {
    const size = await getImageSize(uri);
    const actions: ImageManipulator.Action[] =
      !size || size.width > maxWidth ? [{ resize: { width: maxWidth } }] : [];
    const result = await ImageManipulator.manipulateAsync(uri, actions, {
      compress: 0.65,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    if (result?.uri) {
      cache.set(key, result.uri);
      return result.uri;
    }
  } catch {
    // Se a manipulação falhar, usa a imagem original.
  }
  return uri;
}

export function clearKycImageCache() {
  cache.clear();
}
