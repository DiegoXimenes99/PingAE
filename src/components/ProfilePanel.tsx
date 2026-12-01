import { ArrowDown, ArrowUp, Archive, Award, BadgeCheck, Clock3, FileText, LogOut, MessageCircle, ShieldCheck, Sparkles, Trash2, X } from 'lucide-react'
import { getPingProgress } from '../lib/profileMetrics'
import { incidentTypeLabel } from '../lib/pingTypes'
import Avatar from './Avatar'

export interface ProfileSummary {
  display_name: string
  created_at: string
  reputation: number
  pings: {
    total: number
    verified: number
    disputed: number
    pending: number
    expired?: number
    items: Array<{ id: string; title: string; category: string; incident_type: string; incident_label: string; status: string; created_at: string; expires_at: string | null; report_count: number; validation_participants: number; validation_support: number; validation_challenges: number; confirmations: number; challenges: number }>
  }
  community_votes: number
  achievements: Array<{ id: string; title: string; description: string; progress: number; target: number; earned: boolean }>
  reputation_events: Array<{ reason: string; delta: number; created_at: string }>
}

export interface ProfileNotification {
  id: string
  user_id: string
  ping_id: string
  kind: 'ping_created' | 'ping_confirmed'
  title: string
  message: string
  created_at: string
}

interface Props {
  summary: ProfileSummary
  notifications: ProfileNotification[]
  notificationsReady: boolean
  notificationsSetupMissing: boolean
  onDismissNotification: (id: string) => void
  onClose: () => void
  onDelete: (pingId: string) => void
  onSignOut: () => void | Promise<void>
}
const statusLabels: Record<string, string> = { pending: 'Em análise', verified: 'Corroborado', disputed: 'Contestado', expired: 'Sem atualização' }
const dateLabel = (value: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(value))

export default function ProfilePanel({ summary, notifications, notificationsReady, notificationsSetupMissing, onDismissNotification, onClose, onDelete, onSignOut }: Props) {
  const earnedCount = summary.achievements.filter((item) => item.earned).length
  return <div className="profile-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="profile-panel" role="dialog" aria-modal="true" aria-labelledby="profile-title">
      <header className="profile-header"><div><p className="eyebrow">SUA CONTA</p><h2 id="profile-title">Meu perfil</h2><p className="profile-header-caption">Suas contribuições, explicadas em um só lugar.</p></div><button type="button" onClick={onClose} aria-label="Fechar perfil" aria-keyshortcuts="Escape"><X/></button></header>
      <div className="profile-scroll">
        <section className="profile-identity"><Avatar name={summary.display_name} size="xl" shape="squircle" presence/><div><h3>{summary.display_name}</h3><p>Na comunidade desde {dateLabel(summary.created_at)}</p></div></section>

        <section className="profile-section profile-notifications" aria-labelledby="profile-notifications-title">
          <div className="profile-section-title"><span className="section-icon"><MessageCircle size={18}/></span><div><h3 id="profile-notifications-title">Notificações</h3><p>Novos pings e confirmações das suas contribuições.</p></div><span className="section-count">{notifications.length}</span></div>
          {notificationsSetupMissing ? <p className="profile-empty">Para ativar notificações salvas, execute o bloco “Notificações pessoais” de supabase/setup_ping_rj.sql no SQL Editor do Supabase.</p>
            : !notificationsReady ? <p className="profile-empty" role="status">Carregando suas notificações…</p>
              : notifications.length ? <ul className="profile-notification-list">{notifications.map((notification) => <li className="profile-notification" key={notification.id}>
                <span className={`profile-notification-mark ${notification.kind}`} aria-hidden="true"><MessageCircle size={17}/></span>
                <div className="profile-notification-copy"><strong>{notification.title}</strong><p>{notification.message}</p><time dateTime={notification.created_at}>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(notification.created_at))}</time></div>
                <button type="button" className="profile-notification-dismiss" aria-label={`Dispensar: ${notification.title}`} onClick={() => onDismissNotification(notification.id)}><X size={17}/></button>
              </li>)}</ul>
                : <p className="profile-empty">Você não tem notificações salvas por enquanto.</p>}
        </section>

        <section className="profile-overview" aria-label="Resumo da conta">
          <article className="reputation-card"><div className="reputation-emblem"><ShieldCheck/></div><div><span>REPUTAÇÃO</span><strong>{Number(summary.reputation).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}</strong><small>{summary.reputation_events.length ? 'Pontuação explicada no histórico abaixo' : 'Sua reputação começa com as contribuições'}</small></div></article>
          <div className="profile-stats" aria-label="Resumo dos seus pings">
            <article><FileText/><strong>{summary.pings.total}</strong><span>Publicados</span></article>
            <article><BadgeCheck/><strong>{summary.pings.verified}</strong><span>Corroborados</span></article>
            <article><Clock3/><strong>{summary.pings.pending}</strong><span>Em análise</span></article>
            <article><X/><strong>{summary.pings.disputed}</strong><span>Contestados</span></article>
            <article><Archive/><strong>{summary.pings.expired ?? 0}</strong><span>No histórico</span></article>
          </div>
        </section>
        <p className="profile-participation"><MessageCircle size={17}/><span><strong>{summary.community_votes}</strong> participações em avaliações de pings de outras pessoas</span></p>

        <section className="profile-section achievements-section"><div className="profile-section-title"><span className="section-icon"><Award size={19}/></span><div><h3>Conquistas</h3><p>Marcos das suas contribuições para a comunidade.</p></div><span className="section-count">{earnedCount}/{summary.achievements.length}</span></div>
          <div className="achievement-grid">{summary.achievements.map((achievement) => <article className={`achievement-card ${achievement.earned ? 'achievement-earned' : ''}`} key={achievement.id}>
            <div className="achievement-top"><span className="achievement-icon"><Sparkles size={18}/></span><span className="achievement-progress-label">{achievement.earned ? 'Conquistada' : `${Math.min(achievement.progress, achievement.target)}/${achievement.target}`}</span></div>
            <h4>{achievement.title}</h4><p>{achievement.description}</p>
            <div className="achievement-meter" role="progressbar" aria-label={`Progresso: ${achievement.title}`} aria-valuemin={0} aria-valuemax={achievement.target} aria-valuenow={Math.min(achievement.progress, achievement.target)}><i style={{ width: `${Math.min(100, Math.round(achievement.progress / achievement.target * 100))}%` }}/></div>
          </article>)}</div>
        </section>

        <section className="profile-section"><div className="profile-section-title"><span className="section-icon"><FileText size={18}/></span><div><h3>Meus pings</h3><p>Acompanhe a participação e o status de cada ocorrência.</p></div><span className="section-count">{summary.pings.total}</span></div>
          {summary.pings.items.length ? <div className="profile-ping-list">{summary.pings.items.map((ping) => {
            const status = ping.status === 'verified' ? 'Confirmado' : ping.status === 'disputed' ? 'Contestado' : ping.status === 'expired' ? 'Expirado' : 'Em análise'
            const progress = getPingProgress(ping.validation_participants, ping.validation_support, ping.validation_challenges, status)
            return <article className="profile-ping" key={ping.id}>
              <div className="profile-ping-heading"><span>{incidentTypeLabel(ping.incident_type, ping.incident_label)}</span><time>{dateLabel(ping.created_at)}</time></div>
              <div className="profile-ping-foot"><span className={`profile-status status-${ping.status}`}>{statusLabels[ping.status] ?? ping.status}</span><span className="profile-votes"><span><ArrowUp aria-hidden="true"/>{ping.confirmations}</span><span><ArrowDown aria-hidden="true"/>{ping.challenges}</span></span></div>
              <div className="ping-progress-copy"><strong>{status === 'Confirmado' ? 'Corroborado pela comunidade' : status === 'Contestado' ? 'Contestado pela comunidade' : status === 'Expirado' ? 'Mantido no histórico' : 'Sinais da comunidade em avaliação'}</strong><span>{status === 'Expirado' ? `Sem atualização desde ${dateLabel(ping.expires_at ?? ping.created_at)}` : `${ping.report_count} ${ping.report_count === 1 ? 'relato reunido' : 'relatos reunidos'} · consenso de ${progress.consensus}%`}</span></div>
              <div className="ping-progress-meter" role="progressbar" aria-label={`Sinal atual da avaliação de ${incidentTypeLabel(ping.incident_type, ping.incident_label)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress.value} aria-valuetext={status === 'Confirmado' ? 'Corroborado' : status === 'Contestado' ? 'Contestado' : 'Em avaliação'}><i style={{ width: `${progress.value}%` }}/></div>
              <button type="button" className="profile-delete-ping" onClick={() => onDelete(ping.id)}><Trash2 size={15}/>Excluir este ping</button>
            </article>
          })}</div> : <p className="profile-empty">Seus pings publicados aparecerão aqui.</p>}
        </section>

        <section className="profile-section"><div className="profile-section-title"><span className="section-icon"><MessageCircle size={18}/></span><div><h3>Histórico da reputação</h3><p>Veja o motivo e a data de cada mudança.</p></div><span className="section-count">{summary.reputation_events.length}</span></div>
          {summary.reputation_events.length ? <ul className="reputation-history">{summary.reputation_events.map((event, index) => <li key={`${event.created_at}-${index}`}><span><strong>{event.reason}</strong><small>{dateLabel(event.created_at)}</small></span><b className={event.delta >= 0 ? 'reputation-positive' : 'reputation-negative'}>{event.delta > 0 ? '+' : ''}{Number(event.delta).toLocaleString('pt-BR')}</b></li>)}</ul> : <p className="profile-empty">As mudanças serão explicadas aqui quando houver eventos de reputação.</p>}
        </section>
        <p className="profile-note">O progresso indica participação e consenso, não comprovação dos fatos. Reputação e conquistas também não garantem veracidade.</p>
        <button type="button" className="profile-signout" onClick={() => void onSignOut()}><LogOut size={17}/>Sair da conta</button>
      </div>
    </section>
  </div>
}
