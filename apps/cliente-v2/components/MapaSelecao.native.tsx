type Props = {
  lat: number
  lng: number
  onChange: (lat: number, lng: number) => void
}

export default function MapaSelecao(_props: Props) {
  // No telemóvel usamos o GPS do dispositivo; o mapa de ajuste é só para browser.
  return null
}
