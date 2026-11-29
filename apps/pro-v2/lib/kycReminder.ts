// Durante o piloto os documentos são opcionais. Esta função serve apenas para
// mostrar o estado "Acesso piloto" no perfil; nunca bloqueia navegação nem pedidos.
export function hasTemporaryAccess(profile: unknown): boolean {
  const until = (profile as { temporary_access_until?: string | null } | null)
    ?.temporary_access_until
  if (!until) return false
  const timestamp = new Date(until).getTime()
  return Number.isFinite(timestamp) && timestamp > Date.now()
}
