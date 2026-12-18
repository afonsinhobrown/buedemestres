import { NextResponse } from 'next/server'
import { requireApiActor } from '@/lib/api-auth'
import { extractKycFromImages } from '@/lib/kyc-ocr'
import { isEmptyKycFields } from '@/lib/kyc-ocr-parse'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const ALLOWED_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp']

function isUpload(value: FormDataEntryValue | null): value is File {
  return Boolean(value && typeof value === 'object' && 'arrayBuffer' in value)
}

/**
 * Leitura automática dos dados do BI (OCR) para pré-preencher o ecrã de confirmação.
 * Recebe multipart/form-data com os campos `front` e (opcional) `back`.
 */
export async function POST(req: Request) {
  try {
    const auth = await requireApiActor(req)
    if (!auth.actor) return auth.response

    const contentType = req.headers.get('content-type') || ''
    if (!contentType.toLowerCase().includes('multipart/form-data')) {
      return NextResponse.json({ ok: false, error: 'Envia a imagem do documento.' }, { status: 400 })
    }

    const form = await req.formData().catch(() => null)
    if (!form) {
      return NextResponse.json({ ok: false, error: 'Imagem inválida.' }, { status: 400 })
    }

    const files: File[] = []
    for (const field of ['front', 'back']) {
      const entry = form.getAll(field).find(isUpload) as File | undefined
      if (entry) files.push(entry)
    }
    if (!files.length) {
      return NextResponse.json({ ok: false, error: 'Imagem do documento em falta.' }, { status: 400 })
    }

    for (const file of files) {
      if (file.size > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { ok: false, error: 'Imagem demasiado grande. Tira outra fotografia.' },
          { status: 413 }
        )
      }
      if (file.type && !ALLOWED_TYPES.includes(file.type.toLowerCase())) {
        return NextResponse.json({ ok: false, error: 'Formato de imagem inválido.' }, { status: 415 })
      }
    }

    const buffers = await Promise.all(files.map(async (file) => Buffer.from(await file.arrayBuffer())))
    const { fields, confidence } = await extractKycFromImages(buffers)

    if (isEmptyKycFields(fields)) {
      return NextResponse.json(
        { ok: false, error: 'Não foi possível ler os dados do documento.' },
        { status: 422 }
      )
    }

    return NextResponse.json({ ok: true, data: fields, confidence })
  } catch (error) {
    console.error('[kyc/ocr]', error)
    return NextResponse.json(
      { ok: false, error: 'Leitura automática indisponível. Preenche os dados manualmente.' },
      { status: 502 }
    )
  }
}
