export type PingStatus = 'Em análise' | 'Confirmado' | 'Contestado' | 'Expirado'
export type PingCategory = 'Trânsito' | 'Serviços' | 'Segurança' | 'Comunidade' | 'Local perigoso' | 'Área'
export const pingCategoryClass: Record<PingCategory, string> = {
  'Trânsito': 'traffic', 'Serviços': 'services', 'Segurança': 'safety', 'Comunidade': 'community',
  'Local perigoso': 'dangerous-place', 'Área': 'area',
}
export type AppRole = 'usuario' | 'admin'

export interface Region {
  municipality: string
  neighborhood: string
  administrativeRegion: string
  label: string
  coordinates: [number, number]
}

export interface PingComment {
  id: string
  author: string
  time: string
  text: string
}

export interface Ping {
  id: string
  category: PingCategory
  incidentType: string
  incidentLabel: string
  color: string
  title: string
  description: string
  neighborhood: string
  place: string
  time: string
  coordinates: [number, number]
  areaCoordinates?: [number, number][]
  upvotes: number
  downvotes: number
  status: PingStatus
  comments: PingComment[]
  myVote?: 'up' | 'down'
  isMine?: boolean
  reportCount: number
  validationParticipants: number
  validationSupport: number
  validationChallenges: number
  lastReportedAt: string
  expiresAt: string | null
  needsConfirmation: boolean
  createdAt?: string
}

