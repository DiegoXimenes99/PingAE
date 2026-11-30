import { MapContainer, TileLayer } from 'react-leaflet'

const tileUrl = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const darkTileUrl = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'

export default function MapBackdrop({ darkMode = false }: { darkMode?: boolean }) {
  return <div className="map-backdrop" aria-hidden="true"><MapContainer center={[-22.9068, -43.1817]} zoom={12} zoomControl={false} dragging={false} scrollWheelZoom={false} doubleClickZoom={false} touchZoom={false} keyboard={false}>
    <TileLayer attribution={darkMode ? '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>' : '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'} url={darkMode ? darkTileUrl : tileUrl}/>
  </MapContainer></div>
}
