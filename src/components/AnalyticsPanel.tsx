import { useMemo, useState } from 'react'
import { Activity, ArrowDownLeft, ArrowUpRight, BarChart3, CalendarDays, FileText, MessageCircle, X } from 'lucide-react'
import type { Ping, PingCategory } from '../types'
import { incidentTypeLabel } from '../lib/pingTypes'

interface Props { pings: Ping[]; regionLabel: string; onClose: () => void }

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function Sparkline({ values, label, tone }: { values: number[]; label: string; tone: number }) {
  const max = Math.max(1, ...values)
  const points = values.map((value, index) => `${values.length === 1 ? 60 : index * 120 / (values.length - 1)},${33 - value / max * 25}`)
  const line = `M ${points.join(' L ')}`
  const area = `${line} L 120,40 L 0,40 Z`
  return <svg className={`analytics-sparkline tone-${tone % 5}`} viewBox="0 0 120 40" role="img" aria-label={label}>
    <path className="sparkline-area" key={`area-${values.join('-')}`} d={area}/><path className="sparkline-line" key={`line-${values.join('-')}`} pathLength={1} d={line}/>
  </svg>
}

export default function AnalyticsPanel({ pings, regionLabel, onClose }: Props) {
  const [selectedCategory, setSelectedCategory] = useState<PingCategory | 'Todos'>('Todos')
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    date.setDate(date.getDate() - (6 - index))
    return { key: dayKey(date), label: new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(date).replace('.', '') }
  }), [])
  const categories = useMemo(() => [...new Set(pings.map((ping) => ping.category))].map((category) => {
    const items = pings.filter((ping) => ping.category === category)
    return { category, pings: items.length, reports: items.reduce((sum, ping) => sum + Math.max(1, ping.reportCount), 0) }
  }).sort((a, b) => b.reports - a.reports), [pings])
  const types = useMemo(() => {
    const filtered = selectedCategory === 'Todos' ? pings : pings.filter((ping) => ping.category === selectedCategory)
    const grouped = new Map<string, { label: string; category: PingCategory; reports: number; pings: number; trend: number[] }>()
    for (const ping of filtered) {
      const label = incidentTypeLabel(ping.incidentType, ping.incidentLabel)
      const entry = grouped.get(ping.incidentType) ?? { label, category: ping.category, reports: 0, pings: 0, trend: Array(7).fill(0) }
      entry.reports += Math.max(1, ping.reportCount)
      entry.pings += 1
      const created = new Date(ping.createdAt ?? ping.lastReportedAt)
      const dayIndex = days.findIndex((day) => day.key === dayKey(created))
      if (dayIndex >= 0) entry.trend[dayIndex] += 1
      grouped.set(ping.incidentType, entry)
    }
    return [...grouped.entries()].map(([key, value]) => ({ key, ...value })).sort((a, b) => b.reports - a.reports)
  }, [days, pings, selectedCategory])
  const reportTotal = pings.reduce((sum, ping) => sum + Math.max(1, ping.reportCount), 0)
  const categoryTotals = categories.map((item) => item.reports)
  const categoryMax = Math.max(1, ...categoryTotals)
  const dailyTotal = days.map((_, index) => types.reduce((sum, item) => sum + item.trend[index], 0))

  return <div className="analytics-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
    <section className="analytics-panel" role="dialog" aria-modal="true" aria-labelledby="analytics-title">
      <header className="analytics-header"><div><span className="analytics-header-icon"><BarChart3 size={21}/></span><div><p className="eyebrow">DADOS DA COMUNIDADE</p><h2 id="analytics-title">Levantamentos</h2><p className="analytics-region"><Activity size={14}/>{regionLabel} · raio de 7 km</p></div></div><button type="button" onClick={onClose} aria-label="Fechar dados"><X size={21}/></button></header>
      <div className="analytics-scroll">
        <div className="analytics-summary">
          <article><span><FileText size={16}/>Pings</span><strong>{pings.length}</strong><small>ocorrências registradas</small></article>
          <article><span><MessageCircle size={16}/>Relatos</span><strong>{reportTotal}</strong><small>inclui relatos agrupados</small></article>
          <article><span><BarChart3 size={16}/>Tipos ativos</span><strong>{types.length}</strong><small>tipos de ocorrência</small></article>
        </div>

        <section className="analytics-section" aria-labelledby="analytics-categories-title">
          <div className="analytics-section-heading"><div><h3 id="analytics-categories-title">Por categoria</h3><p>Volume de relatos reunidos por categoria.</p></div></div>
          {categories.length ? <div className="analytics-category-list">{categories.map((item) => <article className="analytics-category-row" key={item.category}>
            <div className="analytics-category-heading"><strong>{item.category}</strong><span>{item.reports} {item.reports === 1 ? 'relato' : 'relatos'}</span></div>
            <div className="analytics-category-track" role="progressbar" aria-label={`Relatos na categoria ${item.category}`} aria-valuemin={0} aria-valuemax={categoryMax} aria-valuenow={item.reports}><i style={{ width: `${Math.max(8, item.reports / categoryMax * 100)}%` }}/></div>
            <small>{item.pings} {item.pings === 1 ? 'ping' : 'pings'} registrados</small>
          </article>)}</div> : <p className="analytics-empty">Ainda não há pings nessa região para comparar.</p>}
        </section>

        <section className="analytics-section" aria-labelledby="analytics-types-title">
          <div className="analytics-section-heading"><div><h3 id="analytics-types-title">Tipos de ocorrência</h3><p>Novos pings registrados nos últimos 7 dias.</p></div><span className="analytics-period"><CalendarDays size={14}/>7 dias</span></div>
          <div className="analytics-filter-tags" role="group" aria-label="Filtrar dados por categoria">{(['Todos', ...categories.map((item) => item.category)] as Array<PingCategory | 'Todos'>).map((category) => <button type="button" key={category} aria-pressed={selectedCategory === category} className={selectedCategory === category ? 'active' : ''} onClick={() => setSelectedCategory(category)}>{category}</button>)}</div>
          {types.length ? <div className="analytics-type-list">{types.map((item, index) => {
            const totalWeek = item.trend.reduce((sum, value) => sum + value, 0)
            const first = item.trend[0] ?? 0
            const last = item.trend[item.trend.length - 1] ?? 0
            const rising = last >= first
            return <article className="analytics-type-card" key={item.key}>
              <div className="analytics-type-info"><span className={`analytics-type-dot tone-${index % 5}`}/><div><strong>{item.label}</strong><small>{item.category} · {item.reports} {item.reports === 1 ? 'relato' : 'relatos'} no total</small></div></div>
              <Sparkline values={item.trend} tone={index} label={`${item.label}: ${item.trend.map((value, day) => `${days[day].label} ${value}`).join(', ')}`}/>
              <div className={`analytics-type-change ${rising ? 'trend-up' : 'trend-down'}`}>{rising ? <ArrowUpRight size={15}/> : <ArrowDownLeft size={15}/>}<strong>{totalWeek}</strong><small>nesta semana</small></div>
            </article>
          })}</div> : <p className="analytics-empty">Nenhuma ocorrência nessa categoria por enquanto.</p>}
          <div className="analytics-week-summary"><span>{selectedCategory === 'Todos' ? 'Todos os tipos' : selectedCategory}</span><Sparkline values={dailyTotal} tone={0} label={`Total diário: ${dailyTotal.map((value, day) => `${days[day].label} ${value}`).join(', ')}`}/><strong>{dailyTotal.reduce((sum, value) => sum + value, 0)} pings</strong></div>
        </section>
        <p className="analytics-footnote">Os dados mostram os pings e relatos disponíveis para esta região. São sinais de participação comunitária, não confirmação independente dos acontecimentos.</p>
      </div>
    </section>
  </div>
}
