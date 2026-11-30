import { useEffect, useMemo, useState } from 'react'
import L from 'leaflet'
import { Circle, CircleMarker, MapContainer, Marker, Polygon, Polyline, Popup, TileLayer, Tooltip, ZoomControl, useMap, useMapEvents } from 'react-leaflet'
import { pingCategoryClass, type Ping } from '../types'
import { incidentImpactRadiusMeters, incidentTypeLabel } from '../lib/pingTypes'
import { safePingColor } from '../lib/pingColors'

interface Props { center: [number, number]; recenterToken: number; pings: Ping[]; selectedId?: string; onSelect: (ping: Ping) => void; pickingLocation: boolean; drawingArea: boolean; areaDraft: [number, number][]; onMapPick: (coords: [number, number]) => void; onAreaPoint: (coords: [number, number]) => void; showAreaOutlines: boolean; showCommunityActivity: boolean }
interface PingCluster { pings: Ping[]; center: L.LatLng }

const tileUrl = import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

function MapController({ center, recenterToken }: { center: [number, number]; recenterToken: number }) {
  const map = useMap()
  useEffect(() => { map.flyTo(center, 14, { duration: 1.1 }) }, [center, recenterToken, map])
  return null
}

function PickMapPoint({ enabled, onPick }: { enabled: boolean; onPick: (coords: [number, number]) => void }) {
  useMapEvents({ click(event) { if (enabled) onPick([event.latlng.lat, event.latlng.lng]) } })
  return null
}

function PickAreaPoints({ enabled, onPoint }: { enabled: boolean; onPoint: (coords: [number, number]) => void }) {
  useMapEvents({ click(event) { if (enabled) onPoint([event.latlng.lat, event.latlng.lng]) } })
  return null
}

function markerIcon(category: string, active: boolean, personallyConfirmed: boolean, status: string, color: string) {
  const statusClass = status === 'Confirmado' ? 'verified' : status === 'Contestado' ? 'disputed' : status === 'Expirado' ? 'expired' : 'pending'
  const typeClass = pingCategoryClass[category as keyof typeof pingCategoryClass] ?? 'community'
  return L.divIcon({
    className: 'ping-map-icon-wrap',
    html: `<div class="ping-marker ping-user-colored status-${statusClass} ${active ? 'active' : ''} ${personallyConfirmed ? 'personally-confirmed' : ''} ping-type-${typeClass}" style="--ping-color:${safePingColor(color)}" aria-hidden="true"><span></span></div>`,
    iconSize: [38, 46], iconAnchor: [19, 38],
  })
}

function clusterIcon(count: number, color: string) {
  return L.divIcon({
    className: 'ping-cluster-wrap',
    html: `<div class="ping-cluster" style="--cluster-color:${safePingColor(color)}" aria-hidden="true"><span>${count}</span></div>`,
    iconSize: [48, 48], iconAnchor: [24, 24],
  })
}

function PingLayers({ pings, selectedId, onSelect, showAreaOutlines, showCommunityActivity }: Pick<Props, 'pings' | 'selectedId' | 'onSelect' | 'showAreaOutlines' | 'showCommunityActivity'>) {
  const map = useMap()
  const [viewportRevision, setViewportRevision] = useState(0)
  useMapEvents({
    zoomend() { setViewportRevision((revision) => revision + 1) },
    moveend() { setViewportRevision((revision) => revision + 1) },
  })

  const clusters = useMemo(() => {
    const groups: Array<{ pings: Ping[]; pixelX: number; pixelY: number }> = []
    for (const ping of pings) {
      const pixel = map.latLngToLayerPoint(ping.coordinates)
      const closest = groups.find((group) => Math.hypot(group.pixelX / group.pings.length - pixel.x, group.pixelY / group.pings.length - pixel.y) < 44)
      if (closest) {
        closest.pings.push(ping)
        closest.pixelX += pixel.x
        closest.pixelY += pixel.y
      } else groups.push({ pings: [ping], pixelX: pixel.x, pixelY: pixel.y })
    }
    return groups.map((group): PingCluster => {
      const centerPixel = L.point(group.pixelX / group.pings.length, group.pixelY / group.pings.length)
      return { pings: group.pings, center: map.layerPointToLatLng(centerPixel) }
    })
  }, [pings, map, viewportRevision])

  const selectPing = (ping: Ping) => (event: L.LeafletMouseEvent) => {
    event.originalEvent.stopPropagation()
    onSelect(ping)
  }

  return <>
    {showAreaOutlines && pings.filter((ping) => ping.areaCoordinates).map((ping) => {
      const highlighted = ping.status === 'Confirmado' || ping.myVote === 'up'
      return <Polygon key={`area-${ping.id}`} positions={ping.areaCoordinates!} pathOptions={{ color: safePingColor(ping.color), fillColor: safePingColor(ping.color), opacity: highlighted ? 1 : .14, fillOpacity: highlighted ? .24 : .035, weight: highlighted && selectedId === ping.id ? 3 : highlighted ? 2 : 1, dashArray: highlighted ? undefined : '5 6' }} eventHandlers={{ click: selectPing(ping) }}>
      <Tooltip sticky className="ping-map-tooltip"><strong>{incidentTypeLabel(ping.incidentType, ping.incidentLabel)}</strong>{ping.description.trim() && <><br/>{ping.description}</>}</Tooltip>
    </Polygon>
    })}
    {showAreaOutlines && pings.filter((ping) => !ping.areaCoordinates && incidentImpactRadiusMeters(ping.incidentType)).map((ping) => {
      const radius = incidentImpactRadiusMeters(ping.incidentType)!
      const visible = ping.status === 'Confirmado' || ping.myVote === 'up'
      return <Circle key={`impact-${ping.id}`} center={ping.coordinates} radius={radius} pathOptions={{ color: safePingColor(ping.color), fillColor: safePingColor(ping.color), opacity: visible ? .9 : .22, fillOpacity: visible ? .16 : .035, weight: selectedId === ping.id ? 3 : 2, dashArray: visible ? undefined : '5 6' }} eventHandlers={{ click: selectPing(ping) }}>
        <Tooltip sticky className="ping-map-tooltip"><strong>{incidentTypeLabel(ping.incidentType, ping.incidentLabel)}</strong><br/>Área aproximada · raio de {radius} m{ping.description.trim() && <><br/>{ping.description}</>}</Tooltip>
      </Circle>
    })}
    {showCommunityActivity && pings.filter((ping) => ping.validationParticipants > 0).map((ping) => <CircleMarker key={`community-${ping.id}`} center={ping.coordinates} radius={Math.min(28, 9 + ping.validationParticipants * 2)} pathOptions={{ color: '#245f4b', weight: 2, opacity: .55, fillColor: '#56a982', fillOpacity: .2 }}>
      <Tooltip sticky className="ping-map-tooltip">Participação comunitária: {ping.validationParticipants} pessoas · {ping.reportCount} relatos</Tooltip>
    </CircleMarker>)}
    {clusters.map((cluster) => {
      const clusterKey = cluster.pings.map((ping) => ping.id).sort().join(':')
      if (cluster.pings.length > 1) return <Marker key={`cluster-${clusterKey}`} position={cluster.center} icon={clusterIcon(cluster.pings.length, cluster.pings[0].color)} title={`${cluster.pings.length} pings próximos`} alt={`${cluster.pings.length} pings próximos`}>
        <Tooltip direction="top" offset={[0, -20]} className="ping-map-tooltip">{cluster.pings.length} pings próximos · clique para escolher</Tooltip>
        <Popup className="ping-cluster-popup"><div className="ping-cluster-list"><strong>{cluster.pings.length} pings nesta localização</strong>{cluster.pings.map((ping) => <button type="button" key={ping.id} onClick={(event) => { L.DomEvent.stopPropagation(event.nativeEvent); map.closePopup(); onSelect(ping) }}><i style={{ backgroundColor: safePingColor(ping.color) }}/><span><b>{incidentTypeLabel(ping.incidentType, ping.incidentLabel)}</b>{ping.description.trim() && <small>{ping.description}</small>}</span></button>)}</div></Popup>
      </Marker>

      const ping = cluster.pings[0]
      return <Marker key={`ping-${ping.id}`} position={ping.coordinates} icon={markerIcon(ping.category, selectedId === ping.id, ping.myVote === 'up', ping.status, ping.color)} title={incidentTypeLabel(ping.incidentType, ping.incidentLabel)} alt={incidentTypeLabel(ping.incidentType, ping.incidentLabel)} eventHandlers={{ click: selectPing(ping) }}>
          <Tooltip direction="top" offset={[0, -18]} className="ping-map-tooltip"><strong>{incidentTypeLabel(ping.incidentType, ping.incidentLabel)}</strong>{ping.description.trim() && <><br/>{ping.description}</>}</Tooltip>
        </Marker>
    })}
  </>
}

export default function MapView({ center, recenterToken, pings, selectedId, onSelect, pickingLocation, drawingArea, areaDraft, onMapPick, onAreaPoint, showAreaOutlines, showCommunityActivity }: Props) {
  return <MapContainer center={center} zoom={13} zoomControl={false} scrollWheelZoom className={`map-canvas ${pickingLocation ? 'pick-cursor' : ''} ${drawingArea ? 'area-draw-active' : ''}`}>
    <MapController center={center} recenterToken={recenterToken}/>
    <PickMapPoint enabled={pickingLocation} onPick={onMapPick}/>
    <PickAreaPoints enabled={drawingArea} onPoint={onAreaPoint}/>
    <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>' url={tileUrl}/>
    <ZoomControl position="bottomright"/>
    <PingLayers pings={pings} selectedId={selectedId} onSelect={onSelect} showAreaOutlines={showAreaOutlines} showCommunityActivity={showCommunityActivity}/>
    {drawingArea && areaDraft.length > 2 && <Polygon positions={areaDraft} pathOptions={{ color: '#171715', fillColor: '#b7a88a', fillOpacity: .24, weight: 3, dashArray: '7 7' }}/>}
    {drawingArea && areaDraft.length > 1 && <Polyline positions={areaDraft} pathOptions={{ color: '#171715', weight: 3, dashArray: '7 7' }}/>}
    {drawingArea && areaDraft.map((point, index) => <CircleMarker key={`area-draft-${index}`} center={point} radius={6} pathOptions={{ color: '#fffdf8', weight: 2, fillColor: '#171715', fillOpacity: 1 }}/>) }
  </MapContainer>
}
