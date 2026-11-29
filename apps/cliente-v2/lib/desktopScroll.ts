import { useEffect } from 'react'
import { Platform } from 'react-native'

/**
 * No browser de desktop o Expo Router desactiva o scroll do body. Quando o rato
 * está nas margens (fora da coluna da app), a roda do rato não chega ao
 * ScrollView interno e parece que a página não desce. Encaminhamos a roda para
 * o contentor com mais conteúdo por percorrer.
 */
export function useDesktopWheelScroll() {
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return

    const onWheel = (event: WheelEvent) => {
      if (!event.deltaY) return

      let node = event.target as HTMLElement | null
      while (node && node !== document.body) {
        const estilo = window.getComputedStyle(node)
        const podeScroll = /(auto|scroll)/.test(estilo.overflowY)
        if (podeScroll && node.scrollHeight > node.clientHeight + 2) return
        node = node.parentElement
      }

      const raiz = document.getElementById('root') || document.body
      const candidato = Array.from(raiz.querySelectorAll<HTMLElement>('*'))
        .filter(
          (el) =>
            el.scrollHeight > el.clientHeight + 2 &&
            /(auto|scroll)/.test(window.getComputedStyle(el).overflowY)
        )
        .reduce<HTMLElement | null>(
          (melhor, el) =>
            !melhor || el.scrollHeight - el.clientHeight > melhor.scrollHeight - melhor.clientHeight
              ? el
              : melhor,
          null
        )

      if (!candidato) return
      const max = candidato.scrollHeight - candidato.clientHeight
      candidato.scrollTop = Math.min(max, Math.max(0, candidato.scrollTop + event.deltaY))
      event.preventDefault()
    }

    document.addEventListener('wheel', onWheel, { passive: false })
    return () => document.removeEventListener('wheel', onWheel)
  }, [])
}
