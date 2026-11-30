import type { PingStatus } from '../types'

export function getPingProgress(participants: number, support: number, challenges: number, status: PingStatus) {
  const safeSupport = Math.max(0, support)
  const safeChallenges = Math.max(0, challenges)
  const total = safeSupport + safeChallenges
  const consensus = total ? Math.max(safeSupport, safeChallenges) / total : 0
  const participationProgress = Math.min(1, Math.max(Math.max(0, participants), total) / 3)
  const consensusProgress = Math.min(1, consensus / 0.7)
  const value = status === 'Confirmado' || status === 'Contestado'
    ? 100
    : Math.round(Math.min(participationProgress, consensusProgress) * 100)
  return { value, consensus: Math.round(consensus * 100), direction: safeChallenges > safeSupport ? 'challenge' as const : 'support' as const }
}
