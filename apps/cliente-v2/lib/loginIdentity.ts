import { supabase } from '@/lib/supabase'

export const SYNTHETIC_EMAIL_DOMAIN = 'sememail.buedemestres.com'

export function normalizarTelemovel(valor: string | null | undefined): string | null {
  const digitos = String(valor ?? '').replace(/\D/g, '')

  let core = digitos
  if (core.length === 12 && core.startsWith('258')) {
    core = core.slice(3)
  } else if (core.length === 10 && core.startsWith('0')) {
    core = core.slice(1)
  }

  if (!/^8\d{8}$/.test(core)) return null

  return `+258${core}`
}

export function emailSinteticoPorTelemovel(valor: string | null | undefined): string | null {
  const telefone = normalizarTelemovel(valor)
  if (!telefone) return null
  return `tel-${telefone.replace(/\D/g, '')}@${SYNTHETIC_EMAIL_DOMAIN}`
}

/**
 * O Supabase Auth só aceita e-mail no signInWithPassword. O login web aceita
 * também o nome curto e o telemóvel; esta RPC aplica a mesma regra às apps.
 * A RPC só devolve o e-mail quando a senha está certa (migration 0297), para
 * não revelar e-mails de outras contas. Tenta cada variante de senha indicada.
 */
export async function resolverEmailLogin(identificador: string, senhas: string[]): Promise<string> {
  const bruto = identificador.trim().toLowerCase()
  if (!bruto) return bruto

  for (const senha of senhas) {
    if (!senha) continue
    try {
      const { data, error } = await supabase.rpc('resolve_login_email', {
        p_identifier: bruto,
        p_password: senha,
      })
      if (!error && typeof data === 'string' && data.trim()) {
        return data.trim().toLowerCase()
      }
    } catch {
      // Se a RPC não estiver disponível, segue com o valor introduzido.
    }
  }

  return emailSinteticoPorTelemovel(bruto) ?? bruto
}

export function normalizarSenhaLogin(senha: string): string {
  return senha.trim()
}

/**
 * Teclados móveis podem capitalizar a primeira letra da palavra-passe mesmo
 * quando o campo é secureTextEntry. Tenta essa variante só como fallback.
 */
export function senhaSemPrimeiraMaiuscula(senha: string): string | null {
  const primeira = senha.charAt(0)
  if (!primeira || primeira === primeira.toLowerCase()) return null
  return primeira.toLowerCase() + senha.slice(1)
}

/**
 * Diagnóstico visível quando o login falha: mostra exactamente que e-mail foi
 * enviado ao Supabase e o tamanho da senha, sem expor a senha em si.
 */
export function descreverErroLogin(email: string, senha: string, erro: any): string {
  const codigo = erro?.status ?? erro?.code ?? '?'
  const mensagem = erro?.message ?? 'Erro desconhecido'
  return `E-mail enviado: ${email}\nTamanho da senha: ${senha.length}\nErro ${codigo}: ${mensagem}`
}
