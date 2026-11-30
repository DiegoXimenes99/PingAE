import type { PingCategory } from '../types'

export interface IncidentTypeOption { id: string; label: string }

export interface OccurrenceOption extends IncidentTypeOption { category: PingCategory }

export const occurrenceOptions: OccurrenceOption[] = [
  ...[
    { id: 'traffic_general', label: 'Outro problema de trânsito' },
    { id: 'traffic_accident', label: 'Acidente' },
    { id: 'traffic_closure', label: 'Via interditada' },
    { id: 'traffic_pothole', label: 'Buraco na via' },
    { id: 'traffic_congestion', label: 'Congestionamento' },
    { id: 'traffic_signage_damaged', label: 'Sinaliza\u00e7\u00e3o danificada' },
    { id: 'traffic_signal_outage', label: 'Sem\u00e1foro apagado' },
    { id: 'bike_lane_blocked', label: 'Ciclovia bloqueada' },
    { id: 'crosswalk_faded', label: 'Faixa de pedestres apagada' },
    { id: 'bus_stop_damaged', label: 'Ponto de \u00f4nibus danificado' },
    { id: 'train_ferry_disruption', label: 'Interrup\u00e7\u00e3o de trem ou barca' },
    { id: 'sunken_asphalt', label: 'Asfalto afundado' },
  ].map((option) => ({ ...option, category: 'Trânsito' as const })),
  ...[
    { id: 'services_general', label: 'Outro serviço afetado' },
    { id: 'water_outage', label: 'Falta de água' },
    { id: 'power_outage', label: 'Falta de energia' },
    { id: 'bad_sidewalk', label: 'Calçada ruim' },
    { id: 'fallen_tree', label: 'Árvore caída' },
    { id: 'loose_wires', label: 'Fios soltos' },
    { id: 'streetlight_outage', label: 'Poste sem iluminação' },
    { id: 'trash_accumulation', label: 'Lixo acumulado' },
    { id: 'sewer_overflow', label: 'Esgoto transbordando' },
    { id: 'open_drain', label: 'Bueiro aberto ou sem tampa' },
    { id: 'water_leak', label: 'Vazamento de \u00e1gua' },
    { id: 'fallen_tree_risk', label: '\u00c1rvore com risco de queda' },
    { id: 'fallen_pole', label: 'Poste ca\u00eddo' },
    { id: 'illegal_dumping', label: 'Descarte irregular' },
    { id: 'water_pollution', label: 'Polui\u00e7\u00e3o da \u00e1gua' },
    { id: 'missed_trash_collection', label: 'Coleta de lixo atrasada' },
    { id: 'public_unit_closed', label: 'Unidade p\u00fablica fechada' },
    { id: 'public_service_disruption', label: 'Servi\u00e7o p\u00fablico interrompido' },
  ].map((option) => ({ ...option, category: 'Serviços' as const })),
  ...[
    { id: 'safety_general', label: 'Outra ocorrência de segurança' },
    { id: 'flooding', label: 'Enchente ou alagamento' },
    { id: 'gunfire', label: 'Tiroteio relatado' },
    { id: 'gunfire_noise', label: 'Barulho de tiros relatado' },
    { id: 'fire_smoke', label: 'Inc\u00eandio ou fuma\u00e7a' },
    { id: 'landslide_risk', label: 'Risco de deslizamento' },
  ].map((option) => ({ ...option, category: 'Segurança' as const })),
  { id: 'community_general', label: 'Aviso comunitário', category: 'Comunidade' },
  { id: 'lost_item', label: 'Objeto perdido', category: 'Comunidade' },
  { id: 'found_item', label: 'Objeto encontrado', category: 'Comunidade' },
  { id: 'community_event', label: 'Evento comunit\u00e1rio', category: 'Comunidade' },
  { id: 'donation_support_point', label: 'Ponto de doa\u00e7\u00e3o ou apoio', category: 'Comunidade' },
  { id: 'dangerous_place', label: 'Local perigoso', category: 'Local perigoso' },
  { id: 'area_general', label: 'Ocorrência em uma área', category: 'Área' },
]

export const pingCategoryOptions: PingCategory[] = [...new Set(occurrenceOptions.map((option) => option.category))]

export const persistentIncidentTypes = new Set([
  'traffic_pothole', 'sunken_asphalt', 'bad_sidewalk', 'fallen_tree', 'loose_wires',
  'streetlight_outage', 'trash_accumulation', 'sewer_overflow', 'open_drain', 'water_leak',
  'fallen_tree_risk', 'fallen_pole', 'illegal_dumping', 'water_pollution',
  'missed_trash_collection', 'public_unit_closed', 'public_service_disruption',
  'water_outage', 'power_outage', 'dangerous_place',
])

export const isPersistentIncident = (incidentType: string) => persistentIncidentTypes.has(incidentType)

const impactRadiusByIncident: Record<string, number> = {
  flooding: 150,
  gunfire: 100,
  gunfire_noise: 100,
  fire_smoke: 150,
  landslide_risk: 50,
  fallen_tree: 50,
  fallen_tree_risk: 50,
  loose_wires: 30,
  fallen_pole: 30,
}

export const incidentImpactRadiusMeters = (incidentType: string) => impactRadiusByIncident[incidentType]

const aliases: Record<string, string> = {
  enchente: 'flooding', alagamento: 'flooding', inundacao: 'flooding', tiros: 'gunfire', tiroteio: 'gunfire',
  'barulho de tiro': 'gunfire_noise', 'barulho de tiros': 'gunfire_noise', 'som de tiros': 'gunfire_noise',
  acidente: 'traffic_accident', 'via interditada': 'traffic_closure', 'falta de agua': 'water_outage',
  'falta de energia': 'power_outage',
  'calcada ruim': 'bad_sidewalk',
  'arvore caida': 'fallen_tree',
  'fios soltos': 'loose_wires',
  'poste sem iluminacao': 'streetlight_outage',
  'lixo acumulado': 'trash_accumulation',
  'esgoto transbordando': 'sewer_overflow',
  'buraco na via': 'traffic_pothole',
  congestionamento: 'traffic_congestion',
  'sinalizacao danificada': 'traffic_signage_damaged',
  'semaforo apagado': 'traffic_signal_outage', semaforo: 'traffic_signal_outage',
  'ciclovia bloqueada': 'bike_lane_blocked',
  'faixa de pedestres apagada': 'crosswalk_faded', 'faixa apagada': 'crosswalk_faded',
  'ponto de onibus danificado': 'bus_stop_damaged',
  'interrupcao de trem ou barca': 'train_ferry_disruption', 'trem parado': 'train_ferry_disruption', 'barca parada': 'train_ferry_disruption',
  'asfalto afundado': 'sunken_asphalt',
  'bueiro aberto ou sem tampa': 'open_drain', 'bueiro aberto': 'open_drain', 'bueiro sem tampa': 'open_drain',
  'vazamento de agua': 'water_leak',
  'arvore com risco de queda': 'fallen_tree_risk',
  'poste caido': 'fallen_pole',
  'descarte irregular': 'illegal_dumping',
  'poluicao da agua': 'water_pollution',
  'coleta de lixo atrasada': 'missed_trash_collection', 'coleta atrasada': 'missed_trash_collection',
  'unidade publica fechada': 'public_unit_closed',
  'servico publico interrompido': 'public_service_disruption', 'servico interrompido': 'public_service_disruption',
  'incendio ou fumaca': 'fire_smoke', incendio: 'fire_smoke', fumaca: 'fire_smoke',
  'risco de deslizamento': 'landslide_risk', deslizamento: 'landslide_risk',
  'objeto perdido': 'lost_item', 'objeto encontrado': 'found_item',
  'evento comunitario': 'community_event', 'ponto de doacao ou apoio': 'donation_support_point', 'ponto de apoio': 'donation_support_point',
}

const normalizeText = (value: string) => value.trim().toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
export const incidentTypeLabel = (id: string, customLabel?: string) => customLabel?.trim() || occurrenceOptions.find((item) => item.id === id)?.label || id.replace(/^custom_/, '').replace(/_/g, ' ')

export function resolveOccurrence(value: string): OccurrenceOption {
  const normalized = normalizeText(value)
  const selected = occurrenceOptions.find((item) => normalizeText(item.label) === normalized)
  const matched = selected ?? occurrenceOptions.find((item) => item.id === aliases[normalized])
  if (matched) return { ...matched, label: value.trim() }

  const slug = normalized.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 55) || 'outros'
  return { id: `custom_${slug}`, label: value.trim(), category: 'Comunidade' }
}
