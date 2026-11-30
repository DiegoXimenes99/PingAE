import { ArrowDown, ArrowUp, Clock3, MessageCircle, MapPin, ShieldCheck, ShieldAlert, CircleDashed } from 'lucide-react'
import type { CSSProperties } from 'react'
import { pingCategoryClass, type Ping } from '../types'
import { incidentTypeLabel } from '../lib/pingTypes'
import { safePingColor } from '../lib/pingColors'
import PingExpiry from './PingExpiry'

interface Props { ping: Ping; selected: boolean; onClick: () => void; onVote: (pingId: string, vote: 'up' | 'down') => void }

export default function PingCard({ ping, selected, onClick, onVote }: Props) {
  const CategoryIcon = ping.category === 'Trânsito' ? '↗' : ping.category === 'Serviços' ? '⌁' : ping.category === 'Segurança' || ping.category === 'Local perigoso' ? '!' : ping.category === 'Área' ? '▧' : '✳'
  const StatusIcon = ping.status === 'Confirmado' ? ShieldCheck : ping.status === 'Contestado' ? ShieldAlert : CircleDashed
  const statusClass = ping.status === 'Confirmado' ? 'confirmed' : ping.status === 'Contestado' ? 'disputed' : ping.status === 'Expirado' ? 'expired' : 'pending'
  return <article className={`ping-card ${selected ? 'is-selected' : ''}`}>
    <button className="ping-main" onClick={onClick} type="button">
      <div className={`ping-category-icon ping-card-user-colored cat-${ping.category.toLowerCase()} ping-type-${pingCategoryClass[ping.category]}`} style={{ '--ping-color': safePingColor(ping.color) } as CSSProperties}>{CategoryIcon}</div>
      <div className="ping-content"><div className="ping-meta"><span>{incidentTypeLabel(ping.incidentType, ping.incidentLabel)}</span><i>·</i><Clock3 size={12}/><span>{ping.time}</span></div>{ping.description.trim() && <p>{ping.description}</p>}<PingExpiry expiresAt={ping.expiresAt} status={ping.status} needsConfirmation={ping.needsConfirmation}/><div className="ping-location"><MapPin size={12}/>{ping.place}</div></div>
      <StatusIcon className={`status-mini status-${statusClass}`} size={16}/>
    </button>
    <div className="ping-card-foot"><span className={`status-label status-text-${statusClass}`}><StatusIcon size={12}/>{ping.status}</span><div className="ping-actions"><button type="button" aria-label="Confirmar ping" disabled={ping.status === 'Expirado'} className={ping.myVote === 'up' ? 'voted-up' : ''} onClick={() => onVote(ping.id, 'up')}><ArrowUp size={14}/>{ping.upvotes}</button><button type="button" aria-label="Contestar ping" disabled={ping.status === 'Expirado'} className={ping.myVote === 'down' ? 'voted-down' : ''} onClick={() => onVote(ping.id, 'down')}><ArrowDown size={14}/>{ping.downvotes}</button><button type="button" aria-label={`${ping.comments.length} comentários`} onClick={onClick}><MessageCircle size={14}/>{ping.comments.length}</button></div></div>
  </article>
}
