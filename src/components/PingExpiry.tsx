import { useEffect, useState } from 'react'
import { Clock3 } from 'lucide-react'

interface Props {
  expiresAt: string | null
  status: string
  needsConfirmation?: boolean
  detail?: boolean
}

function formatTimeLeft(milliseconds: number) {
  const minutes = Math.ceil(milliseconds / 60_000)
  if (minutes <= 1) return 'Expira em menos de 1 min'
  if (minutes < 60) return `Expira em ${minutes} min`

  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  if (hours < 24) return `Expira em ${hours}h${remainingMinutes ? ` ${remainingMinutes}min` : ''}`

  const days = Math.floor(hours / 24)
  const remainingHours = hours % 24
  return `Expira em ${days}d${remainingHours ? ` ${remainingHours}h` : ''}`
}

export default function PingExpiry({ expiresAt, status, needsConfirmation = false, detail = false }: Props) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  if (!expiresAt) return <span className={`ping-expiry ping-expiry-normal${detail ? ' ping-expiry-detail' : ''}`} title="Este tipo de ping não tem prazo automático; relatos e confirmações ajudam a manter as informações atualizadas.">
    <Clock3 size={14} aria-hidden="true"/><span>{needsConfirmation ? 'Precisa de confirmação da comunidade' : 'Sem prazo de expiração'}</span>
  </span>

  const remaining = Date.parse(expiresAt) - now
  const expired = status === 'Expirado' || remaining <= 0
  const urgency = expired ? 'expired' : needsConfirmation ? 'soon' : remaining <= 60 * 60_000 ? 'urgent' : remaining <= 3 * 60 * 60_000 ? 'soon' : 'normal'
  const label = expired ? 'Prazo encerrado \u00b7 no hist\u00f3rico' : needsConfirmation ? `Precisa de confirma\u00e7\u00e3o \u00b7 ${formatTimeLeft(remaining).toLowerCase()}` : formatTimeLeft(remaining)

  return <span className={`ping-expiry ping-expiry-${urgency}${detail ? ' ping-expiry-detail' : ''}`} title="O prazo pode ser renovado quando um novo relato próximo for associado a este acontecimento.">
    <Clock3 size={14} aria-hidden="true"/><span>{label}</span>
  </span>
}
