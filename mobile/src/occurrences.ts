export const categories = [
  { id: 'traffic', label: 'Trânsito' },
  { id: 'services', label: 'Serviços' },
  { id: 'safety', label: 'Segurança' },
  { id: 'community', label: 'Comunidade' },
  { id: 'dangerous_place', label: 'Local perigoso' },
  { id: 'area', label: 'Área' },
] as const

export const occurrences: Record<string, { id: string; label: string }[]> = {
  traffic: [
    { id: 'traffic_general', label: 'Outro problema de trânsito' }, { id: 'traffic_accident', label: 'Acidente' },
    { id: 'traffic_closure', label: 'Via interditada' }, { id: 'traffic_pothole', label: 'Buraco na via' },
    { id: 'traffic_congestion', label: 'Congestionamento' }, { id: 'traffic_signage_damaged', label: 'Sinalização danificada' },
    { id: 'traffic_signal_outage', label: 'Semáforo apagado' }, { id: 'bike_lane_blocked', label: 'Ciclovia bloqueada' },
    { id: 'crosswalk_faded', label: 'Faixa de pedestres apagada' }, { id: 'bus_stop_damaged', label: 'Ponto de ônibus danificado' },
    { id: 'train_ferry_disruption', label: 'Interrupção de trem ou barca' }, { id: 'sunken_asphalt', label: 'Asfalto afundado' },
  ],
  services: [
    { id: 'services_general', label: 'Outro serviço afetado' }, { id: 'water_outage', label: 'Falta de água' },
    { id: 'power_outage', label: 'Falta de energia' }, { id: 'bad_sidewalk', label: 'Calçada ruim' },
    { id: 'fallen_tree', label: 'Árvore caída' }, { id: 'loose_wires', label: 'Fios soltos' },
    { id: 'streetlight_outage', label: 'Poste sem iluminação' }, { id: 'trash_accumulation', label: 'Lixo acumulado' },
    { id: 'sewer_overflow', label: 'Esgoto transbordando' }, { id: 'open_drain', label: 'Bueiro aberto ou sem tampa' },
    { id: 'water_leak', label: 'Vazamento de água' }, { id: 'fallen_tree_risk', label: 'Árvore com risco de queda' },
    { id: 'fallen_pole', label: 'Poste caído' }, { id: 'illegal_dumping', label: 'Descarte irregular' },
    { id: 'water_pollution', label: 'Poluição da água' }, { id: 'missed_trash_collection', label: 'Coleta de lixo atrasada' },
    { id: 'public_unit_closed', label: 'Unidade pública fechada' }, { id: 'public_service_disruption', label: 'Serviço público interrompido' },
  ],
  safety: [
    { id: 'safety_general', label: 'Outra ocorrência de segurança' }, { id: 'flooding', label: 'Enchente ou alagamento' },
    { id: 'gunfire', label: 'Tiroteio relatado' }, { id: 'gunfire_noise', label: 'Barulho de tiros relatado' },
    { id: 'fire_smoke', label: 'Incêndio ou fumaça' }, { id: 'landslide_risk', label: 'Risco de deslizamento' },
  ],
  community: [
    { id: 'community_general', label: 'Aviso comunitário' }, { id: 'lost_item', label: 'Objeto perdido' },
    { id: 'found_item', label: 'Objeto encontrado' }, { id: 'community_event', label: 'Evento comunitário' },
    { id: 'donation_support_point', label: 'Ponto de doação ou apoio' }, { id: 'custom_other', label: 'Outra ocorrência (escrever)' },
  ],
  dangerous_place: [{ id: 'dangerous_place', label: 'Local perigoso' }],
  area: [{ id: 'area_general', label: 'Ocorrência em uma área' }],
}

export const colors = ['#292A28', '#267A57', '#2673A5', '#B74C3D', '#C08A22', '#7556A6', '#B74D83', '#536577']
