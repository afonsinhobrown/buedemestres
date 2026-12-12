// Formatação do preço e do modo de execução dos serviços do catálogo.
// O valor cobrado é sempre calculado no servidor (compute_service_total);
// isto é só o que o cliente vê antes de pedir.

export type ServicoPreco = {
  pricing_mode: string
  fulfillment_mode?: string | null
  fixed_labor_amount: number | null
  min_labor: number | null
  max_labor: number | null
}

const mt = (valor: number) => `MT ${Number(valor).toLocaleString('pt-MZ')}`

export function formatarPrecoServico(s: ServicoPreco): string {
  const base = s.fixed_labor_amount ?? s.min_labor
  if (s.pricing_mode === 'quote' || base == null) {
    return base != null ? `Sob orçamento (desde ${mt(base)})` : 'Sob orçamento'
  }
  if (s.pricing_mode === 'hourly') return `${mt(base)} / hora`
  if (s.pricing_mode === 'hybrid') {
    return s.max_labor != null && Number(s.max_labor) > Number(base)
      ? `${mt(base)} – ${mt(s.max_labor)}`
      : `A partir de ${mt(base)}`
  }
  return `${mt(base)} (preço fixo)`
}

export function textoModoExecucao(modo?: string | null): string | null {
  switch (modo) {
    case 'remote':
      return '💻 Serviço online: não há deslocação nem visita ao local.'
    case 'pickup':
      return '🏪 Vais tu ao mestre: não pagas deslocação. Vês a morada dele quando aceitar o pedido.'
    case 'delivery':
      return '🛵 Recolha e entrega por estafeta: o valor já inclui o transporte.'
    default:
      return null
  }
}

export function semDeslocacao(modo?: string | null): boolean {
  return !!modo && modo !== 'on_site'
}
