import { Platform } from 'react-native'

/**
 * Regras das lojas (Google Play / App Store).
 *
 * Nas apps nativas só se paga por serviços físicos (comissão dos trabalhos
 * concluídos, paga com o saldo da PaySuite), o que fica fora do Play Billing.
 * Os "planos de pedidos" e o programa de afiliados (que dá desconto nos planos)
 * são funcionalidades digitais: aparecem apenas na versão web.
 * Nem preços nem ecrãs informativos: mostrá-los com um botão para carregar o
 * saldo no site conta como encaminhar para pagamento fora da loja.
 * Não colocar na app nativa nenhum link ou texto que mande o mestre pagá-los fora.
 */
export const DIGITAL_PURCHASES_ENABLED = Platform.OS === 'web'

const WEB_ONLY_ROUTES = ['/planos', '/afiliados']

export function isRouteAvailable(href: string): boolean {
  return DIGITAL_PURCHASES_ENABLED || !WEB_ONLY_ROUTES.includes(href)
}
