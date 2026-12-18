export type KycExtractedData = {
  nome: string
  numeroDoc: string
  dataNascimento: string
  dataValidade: string
}

export type KycDraft = {
  frontUri: string | null
  backUri: string | null
  selfieUri: string | null
  docNumber: string
  extracted: KycExtractedData | null
}

let draft: KycDraft = {
  frontUri: null,
  backUri: null,
  selfieUri: null,
  docNumber: '',
  extracted: null,
}

export function getKycDraft(): KycDraft {
  return draft
}

export function updateKycDraft(patch: Partial<KycDraft>) {
  draft = { ...draft, ...patch }
}

export function resetKycDraft() {
  draft = {
    frontUri: null,
    backUri: null,
    selfieUri: null,
    docNumber: '',
    extracted: null,
  }
}
