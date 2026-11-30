import { useMemo, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { ArrowRight, MapPin, Search, ShieldCheck } from 'lucide-react'
import { regions } from '../data/regions'
import type { Region } from '../types'
import MapBackdrop from './MapBackdrop'
import BrandLogo from './BrandLogo'
import ThemeToggle from './ThemeToggle'
import { matchesSearchTerms, normalizeSearchText } from '../lib/searchText'

interface Props { onChoose: (region: Region) => void; userName: string; darkMode: boolean; onThemeToggle: (event: ReactMouseEvent<HTMLButtonElement>) => void }

export default function RegionGate({ onChoose, userName, darkMode, onThemeToggle }: Props) {
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Region | null>(null)
  const filtered = useMemo(() => {
    const matches = regions.filter((region) => matchesSearchTerms(
      `${region.neighborhood} ${region.municipality} ${region.administrativeRegion}`,
      query,
    ))
    const normalizedQuery = normalizeSearchText(query)
    if (!normalizedQuery) return matches
    return matches.sort((a, b) => {
      const rank = (region: Region) => {
        const neighborhood = normalizeSearchText(region.neighborhood)
        const administrativeRegion = normalizeSearchText(region.administrativeRegion)
        const municipality = normalizeSearchText(region.municipality)
        if (neighborhood === normalizedQuery) return 0
        if (administrativeRegion === normalizedQuery) return 1
        if (municipality === normalizedQuery) return 2
        if (neighborhood.startsWith(normalizedQuery)) return 3
        if (administrativeRegion.startsWith(normalizedQuery)) return 4
        if (municipality.startsWith(normalizedQuery)) return 5
        return 6
      }
      return rank(a) - rank(b) || a.neighborhood.localeCompare(b.neighborhood, 'pt-BR')
    })
  }, [query])

  return <main className="gate-screen">
    <ThemeToggle dark={darkMode} onToggle={onThemeToggle} className="theme-toggle-floating"/>
    <MapBackdrop darkMode={darkMode}/>
    <div className="gate-map-art" aria-hidden="true"><span className="map-river"/><span className="map-road road-one"/><span className="map-road road-two"/><span className="map-green green-one"/><span className="map-green green-two"/></div>
    <header className="gate-brand"><BrandLogo className="gate-brand-logo"/></header>
    <section className="gate-card">
      <div className="gate-icon"><MapPin size={23}/></div>
      <p className="eyebrow">BEM-VINDO, {userName.toUpperCase()}</p>
      <h1>Qual é a sua<br/><em>região de referência?</em></h1>
      <p className="gate-intro">Vamos aproximar o mapa do que importa para você. Essa escolha é privada e pode ser alterada depois.</p>
      <label className="region-search"><Search size={18}/><input aria-label="Buscar bairro, município ou região administrativa" value={query} onChange={(event) => { setQuery(event.target.value); setSelected(null) }} placeholder="Busque bairro, município ou região" autoFocus/></label>
      <div className="region-results" role="listbox" aria-label="Regiões disponíveis">
        {filtered.map((region, index) => <button type="button" role="option" aria-setsize={filtered.length} aria-posinset={index + 1} aria-selected={selected?.label === region.label} className={`region-option ${selected?.label === region.label ? 'selected' : ''}`} key={region.label} onClick={() => setSelected(region)}>
          <span className="region-pin"><MapPin size={16}/></span><span className="region-copy"><strong>{region.neighborhood}</strong><small>{region.municipality} <i>·</i> {region.administrativeRegion}</small></span><span className="region-radio"/>
        </button>)}
        {filtered.length === 0 && <p className="no-results">Não encontramos essa região por aqui ainda.</p>}
      </div>
      <div className="privacy-note"><ShieldCheck size={16}/><span>Região de referência não é endereço. Ela nunca aparece publicamente.</span></div>
      <button className="continue-button" type="button" disabled={!selected} onClick={() => selected && onChoose(selected)}>Entrar no mapa <ArrowRight size={18}/></button>
    </section>
    <div className="gate-coordinates"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a><span>•</span> RIO DE JANEIRO</div>
  </main>
}
