import * as Location from 'expo-location'

export type PresenceLocation = {
  p_lat: number
  p_lng: number
  p_accuracy_m: number | null
}

let ultimaPosicao: PresenceLocation | null = null
let permissaoNegada = false

function comTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ])
}

/**
 * Posição actual do mestre para gravar em provider_presence.
 * Sem localização o mestre não aparece na procura (nearby_providers usa
 * ST_DWithin). Em caso de falha devolve a última posição conhecida.
 */
export async function obterLocalizacaoPresenca(
  pedirPermissao = false
): Promise<PresenceLocation | null> {
  try {
    if (permissaoNegada && !pedirPermissao) return ultimaPosicao

    const atual = await Location.getForegroundPermissionsAsync()
    let concedida = atual.status === 'granted'
    if (!concedida && pedirPermissao) {
      const pedido = await Location.requestForegroundPermissionsAsync()
      concedida = pedido.status === 'granted'
    }
    if (!concedida) {
      permissaoNegada = true
      return ultimaPosicao
    }
    permissaoNegada = false

    const posicao = await comTimeout(
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      12000
    )
    if (posicao?.coords) {
      ultimaPosicao = {
        p_lat: posicao.coords.latitude,
        p_lng: posicao.coords.longitude,
        p_accuracy_m:
          typeof posicao.coords.accuracy === 'number'
            ? Math.round(posicao.coords.accuracy)
            : null,
      }
    }
  } catch (e) {
    console.warn('Localização do mestre indisponível:', e)
  }
  return ultimaPosicao
}
