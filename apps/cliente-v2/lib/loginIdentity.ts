import { supabase } from '@/lib/supabase'

/**
 * O Supabase Auth só aceita e-mail no signInWithPassword. O login web aceita
 * também o nome curto; esta RPC aplica a mesma regra às apps.
 */
export async function resolverEmailLogin(identificador: string): Promise<string> {
  const bruto = identificador.trim().toLowerCase()
  if (!bruto) return bruto

  try {
    const { data, error } = await supabase.rpc('resolve_login_email', {
      p_identifier: bruto,
    })
    if (!error && typeof data === 'string' && data.trim()) {
      return data.trim().toLowerCase()
    }
  } catch {
    // Se a RPC não estiver disponível, segue com o valor introduzido.
  }

  return bruto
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
