import { useEffect, useRef } from 'react'
import * as L from 'leaflet'

type Props = {
  lat: number
  lng: number
  onChange: (lat: number, lng: number) => void
}

export default function MapaSelecao({ lat, lng, onChange }: Props) {
  const holder = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    if (!holder.current || mapRef.current) return

    if (!document.querySelector('link[data-leaflet-css]')) {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
      link.setAttribute('data-leaflet-css', '1')
      document.head.appendChild(link)
    }

    const map = L.map(holder.current, {
      center: [lat, lng],
      zoom: 15,
      scrollWheelZoom: true,
    })
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
    }).addTo(map)

    const marker = L.marker([lat, lng], { draggable: true }).addTo(map)

    map.on('click', (evento: L.LeafletMouseEvent) => {
      const ponto = evento.latlng
      marker.setLatLng(ponto)
      onChangeRef.current(ponto.lat, ponto.lng)
    })
    marker.on('dragend', () => {
      const ponto = marker.getLatLng()
      onChangeRef.current(ponto.lat, ponto.lng)
    })

    mapRef.current = map
    markerRef.current = marker

    return () => {
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
    // O mapa é criado uma vez; as mudanças de coordenadas são aplicadas abaixo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const marker = markerRef.current
    if (!map || !marker) return
    const actual = marker.getLatLng()
    if (Math.abs(actual.lat - lat) < 0.00001 && Math.abs(actual.lng - lng) < 0.00001) return
    marker.setLatLng([lat, lng])
    map.panTo([lat, lng])
  }, [lat, lng])

  return <div ref={holder} style={{ width: '100%', height: '100%' }} />
}
