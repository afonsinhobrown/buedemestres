import fs from 'node:fs'
import path from 'node:path'
import { createWorker, OEM } from 'tesseract.js'
import { parseKycDocumentText, type KycOcrFields } from './kyc-ocr-parse'

const POR_CDN = 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/por/4.0.0'

function resolveLangPath(): string {
  const candidates = [
    path.join(process.cwd(), 'node_modules', '@tesseract.js-data', 'por', '4.0.0'),
    path.join(process.cwd(), '..', '..', 'node_modules', '@tesseract.js-data', 'por', '4.0.0'),
    path.join(process.cwd(), '..', 'node_modules', '@tesseract.js-data', 'por', '4.0.0'),
  ]
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(path.join(candidate, 'por.traineddata.gz'))) return candidate
    } catch {
      // continua para o próximo candidato
    }
  }
  return POR_CDN
}

export type KycOcrResult = {
  fields: KycOcrFields
  confidence: number
}

/**
 * Lê os dados do BI a partir das imagens (frente e, opcionalmente, verso).
 * As imagens são processadas em memória e não ficam guardadas no servidor.
 */
export async function extractKycFromImages(images: Buffer[]): Promise<KycOcrResult> {
  if (!images.length) {
    return {
      fields: { nome: null, numeroDoc: null, dataNascimento: null, dataValidade: null },
      confidence: 0,
    }
  }

  const worker = await createWorker('por', OEM.LSTM_ONLY, {
    langPath: resolveLangPath(),
    cacheMethod: 'none',
    gzip: true,
    logger: () => {},
  })

  try {
    const texts: string[] = []
    let confidence = 0
    for (const image of images) {
      const { data } = await worker.recognize(image)
      if (data?.text) texts.push(data.text)
      if (typeof data?.confidence === 'number') {
        confidence = Math.max(confidence, data.confidence)
      }
    }

    const fields = parseKycDocumentText(texts.join('\n'))
    return { fields, confidence: Math.round(confidence) }
  } finally {
    await worker.terminate().catch(() => {})
  }
}
