import { supabase } from './supabase'
import type { Ping, PingCategory, PingStatus } from '../types'
import { DEFAULT_PING_COLOR } from './pingColors'
import { isPersistentIncident } from './pingTypes'

const categoryToDb: Record<PingCategory, string> = {
  Trânsito: 'traffic', Serviços: 'services', Segurança: 'safety', Comunidade: 'community', 'Local perigoso': 'dangerous_place', Área: 'area',
}
const categoryFromDb: Record<string, PingCategory> = {
  traffic: 'Trânsito', services: 'Serviços', safety: 'Segurança', community: 'Comunidade', dangerous_place: 'Local perigoso', area: 'Área',
}
const statusFromDb: Record<string, PingStatus> = {
  pending: 'Em análise', verified: 'Confirmado', disputed: 'Contestado', expired: 'Expirado',
}

function timeLabel(timestamp: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(timestamp).getTime()) / 60_000))
  if (minutes < 1) return 'agora'
  if (minutes < 60) return `há ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `há ${hours} h`
  return `há ${Math.floor(hours / 24)} d`
}

function requireSupabase() {
  if (!supabase) throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY em .env.local.')
  return supabase
}

export async function loadPings(): Promise<Ping[]> {
  const client = requireSupabase()
  const { error: purgeError } = await client.rpc('purge_expired_unvalidated_pings')
  if (purgeError && purgeError.code !== 'PGRST202' && purgeError.code !== '42883') throw purgeError
  const [pings, counts, comments, myVotes, authoredPings] = await Promise.all([
    client.from('pings').select('id,category,incident_type,incident_label,title,description,latitude,longitude,area_geometry,color,status,created_at,last_reported_at,expires_at,report_count,validation_participants,validation_support,validation_challenges').order('created_at', { ascending: false }).limit(300),
    client.from('ping_vote_counts').select('ping_id,confirmations,challenges'),
    client.from('ping_comments').select('id,ping_id,author_display_name,body,created_at').order('created_at', { ascending: true }).limit(1000),
    client.rpc('my_ping_votes'),
    client.rpc('my_authored_ping_ids'),
  ])
  if (pings.error?.code === '42703' && pings.error.message.includes('area_geometry')) {
    throw new Error('O Supabase ainda não tem os tipos de área. No SQL Editor, execute primeiro o bloco 202611270007 e depois 202611270008 de supabase/setup_ping_rj.sql. Depois recarregue o site.')
  }
  if (pings.error?.code === '42703' && pings.error.message.includes('color')) {
    throw new Error('O Supabase ainda não tem as cores dos pings e as novas ocorrências. Execute apenas o bloco 202611270013 de supabase/setup_ping_rj.sql no SQL Editor.')
  }
  if (pings.error?.code === '42703' && /incident_type|incident_label|expires_at|report_count|last_reported_at|validation_/.test(pings.error.message)) {
    throw new Error('O Supabase ainda não tem o agrupamento e a expiração automática. Execute apenas o bloco 202611270011 de supabase/setup_ping_rj.sql no SQL Editor, após os blocos anteriores.')
  }
  if (pings.error?.code === 'PGRST202' || pings.error?.code === '42883') {
    throw new Error('O Supabase ainda não tem as funções de agrupamento e validação. Execute apenas o bloco 202611270011 de supabase/setup_ping_rj.sql no SQL Editor, após os blocos anteriores.')
  }
  if (authoredPings.error?.code === 'PGRST202' || authoredPings.error?.code === '42883') {
    throw new Error('O Supabase ainda não permite identificar seus pings. Execute apenas o bloco 202611270010 de supabase/setup_ping_rj.sql no SQL Editor.')
  }
  for (const result of [pings, counts, comments, myVotes, authoredPings]) if (result.error) throw result.error

  const countById = new Map<string, { up: number; down: number }>((counts.data ?? []).map((item: { ping_id: string; confirmations: number | null; challenges: number | null }) => [item.ping_id, { up: item.confirmations ?? 0, down: item.challenges ?? 0 }]))
  const voteById = new Map<string, 'up' | 'down'>((myVotes.data ?? []).map((item: { ping_id: string; value: number }) => [item.ping_id, item.value === 1 ? 'up' as const : 'down' as const]))
  const authoredPingIds = new Set<string>((authoredPings.data ?? []).map((item: { ping_id: string }) => item.ping_id))
  const commentsById = new Map<string, Ping['comments']>()
  for (const row of comments.data ?? []) {
    const entries = commentsById.get(row.ping_id) ?? []
    entries.push({ id: row.id, author: row.author_display_name || 'Pessoa da comunidade', text: row.body, time: timeLabel(row.created_at) })
    commentsById.set(row.ping_id, entries)
  }

  return (pings.data ?? []).map((row) => {
    const count = countById.get(row.id) ?? { up: 0, down: 0 }
    const indefinite = row.category === 'dangerous_place'
    const expired = !indefinite && row.expires_at !== null && new Date(row.expires_at).getTime() <= Date.now()
    // Local perigoso não expira automaticamente. Ignore também um status
    // `expired` legado vindo do banco para manter esses pings ativos no site.
    const dbStatus = indefinite && row.status === 'expired' ? 'pending' : row.status
    const needsConfirmation = (row.category === 'dangerous_place' || isPersistentIncident(row.incident_type)) && !expired && Date.now() - new Date(row.last_reported_at).getTime() >= 7 * 24 * 60 * 60 * 1000
    return {
      id: row.id, category: categoryFromDb[row.category], incidentType: row.incident_type, incidentLabel: row.incident_label, color: row.color ?? DEFAULT_PING_COLOR, title: row.title, description: row.description,
      neighborhood: 'Ocorrência', place: row.area_geometry ? `Área marcada · ${row.latitude.toFixed(3)}, ${row.longitude.toFixed(3)}` : `Local marcado · ${row.latitude.toFixed(3)}, ${row.longitude.toFixed(3)}`,
      time: timeLabel(row.last_reported_at), coordinates: [row.latitude, row.longitude], areaCoordinates: row.area_geometry?.coordinates?.[0]?.map(([longitude, latitude]: [number, number]) => [latitude, longitude]), upvotes: count.up, downvotes: count.down,
      status: expired ? 'Expirado' : statusFromDb[dbStatus] ?? 'Em análise', comments: commentsById.get(row.id) ?? [], myVote: voteById.get(row.id), isMine: authoredPingIds.has(row.id), reportCount: row.report_count ?? 1, validationParticipants: row.validation_participants ?? 0, validationSupport: row.validation_support ?? 0, validationChallenges: row.validation_challenges ?? 0, lastReportedAt: row.last_reported_at, expiresAt: indefinite ? null : row.expires_at, needsConfirmation, createdAt: row.created_at,
    }
  })
}

export interface SimilarPing {
  id: string
  title: string
  category: string
  incident_type: string
  incident_label: string
  status: string
  latitude: number
  longitude: number
  last_reported_at: string
  report_count: number
  distance_m: number
}

export async function findSimilarPings(input: { category: PingCategory; incidentType: string; coordinates: [number, number]; isArea: boolean }): Promise<SimilarPing[]> {
  const client = requireSupabase()
  const { data, error } = await client.rpc('find_similar_pings', {
    p_category: categoryToDb[input.category], p_event_type: input.incidentType,
    p_latitude: input.coordinates[0], p_longitude: input.coordinates[1], p_is_area: input.isArea,
  })
  if (error) throw error
  return (data ?? []) as SimilarPing[]
}

export async function submitPingReport(input: { category: PingCategory; incidentType: string; incidentLabel: string; description: string; color: string; coordinates: [number, number]; areaCoordinates?: [number, number][]; existingPingId?: string | null }) {
  const client = requireSupabase()
  const areaGeometry = input.areaCoordinates ? { type: 'Polygon', coordinates: [input.areaCoordinates.map(([latitude, longitude]) => [longitude, latitude])] } : null
  const { data, error } = await client.rpc('submit_ping_report', {
    p_category: categoryToDb[input.category], p_event_type: input.incidentType, p_event_label: input.incidentLabel,
    p_description: input.description, p_color: input.color,
    p_latitude: input.coordinates[0], p_longitude: input.coordinates[1],
    p_area_geometry: areaGeometry, p_existing_ping_id: input.existingPingId ?? null,
  })
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    throw new Error('O Supabase ainda não tem a versão atual da criação de pings. Execute a versão atualizada de supabase/setup_ping_rj.sql no SQL Editor.')
  }
  if (error?.message.includes('Invalid incident type for this category')) {
    throw new Error('O Supabase está com a lista de ocorrências antiga. Execute somente a Etapa 016 de supabase/setup_ping_rj.sql no SQL Editor e tente novamente.')
  }
  if (error) throw error
  const result = Array.isArray(data) ? data[0] : data
  if (!result?.ping_id) throw new Error('O Supabase não retornou o identificador do ping salvo.')
  return { id: result.ping_id as string, grouped: Boolean(result.grouped), expiresAt: result.expires_at as string | null }
}

export async function deletePing(pingId: string) {
  const client = requireSupabase()
  const { data, error } = await client.from('pings').delete().eq('id', pingId).select('id').maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Não foi possível excluir este ping. Somente quem criou ou uma conta administradora pode removê-lo.')
}

export async function castVote(pingId: string, vote: 'up' | 'down' | undefined) {
  const client = requireSupabase()
  const value = vote === 'up' ? 1 : vote === 'down' ? -1 : 0
  const { error } = await client.rpc('cast_ping_vote', { p_ping_id: pingId, p_value: value })
  if (error) throw error
}

export async function confirmPingStillExists(pingId: string) {
  const client = requireSupabase()
  const { error } = await client.rpc('confirm_ping_still_exists', { p_ping_id: pingId })
  if (error?.code === 'PGRST202' || error?.code === '42883') {
    throw new Error('A confirma??o de ocorr?ncias persistentes ainda n?o foi ativada no Supabase. Execute a etapa 015 de supabase/setup_ping_rj.sql no SQL Editor.')
  }
  if (error) throw error
}

export async function addComment(pingId: string, body: string) {
  const client = requireSupabase()
  const { data: { user }, error: userError } = await client.auth.getUser()
  if (userError) throw userError
  if (!user) throw new Error('Entre na sua conta para comentar.')
  const { error } = await client.from('ping_comments').insert({ ping_id: pingId, author_id: user.id, body })
  if (error) throw error
}
