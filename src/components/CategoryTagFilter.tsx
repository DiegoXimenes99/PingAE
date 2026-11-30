import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, SlidersHorizontal, X } from 'lucide-react'


interface Props {
  categories: string[]
  selected: string[]
  open: boolean
  onOpenChange: (open: boolean) => void
  onChange: (categories: string[]) => void
}

const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')

export default function CategoryTagFilter({ categories, selected, open, onOpenChange, onChange }: Props) {
  const [query, setQuery] = useState('')
  const [activeSuggestion, setActiveSuggestion] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const suggestions = useMemo(() => categories.filter((category) => !selected.includes(category) && normalize(category).includes(normalize(query.trim()))), [categories, selected, query])

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) onOpenChange(false)
    }
    window.addEventListener('pointerdown', closeOutside)
    return () => window.removeEventListener('pointerdown', closeOutside)
  }, [open, onOpenChange])

  const add = (category: string) => {
    if (category === 'Todos') onChange(['Todos'])
    else onChange([...selected.filter((item) => item !== 'Todos'), category])
    setQuery('')
    setActiveSuggestion(0)
    inputRef.current?.focus()
  }
  const remove = (category: string) => {
    const next = selected.filter((item) => item !== category)
    onChange(next.length ? next : ['Todos'])
  }
  const chooseFirstMatch = () => {
    const match = suggestions.find((category) => normalize(category) === normalize(query.trim())) ?? suggestions[activeSuggestion] ?? suggestions[0]
    if (match) add(match)
  }

  return <div ref={rootRef} className={`category-filter-control ${open ? 'category-filter-open' : ''}`}>
    <button type="button" className="category-filter-trigger" aria-expanded={open} aria-controls="category-filter-panel" onClick={() => onOpenChange(!open)}>
      <SlidersHorizontal size={17}/><span>Configurar filtros</span><b>{selected.includes('Todos') ? 'Todos' : selected.length}</b><ChevronDown size={16}/>
    </button>
    <div className="category-filter-selected" aria-label="Categorias selecionadas">
      {selected.map((category) => <span className={`category-filter-chip ${category === 'Todos' ? 'category-filter-all' : ''}`} key={category}>
        {category === 'Todos' ? <Check size={13}/> : null}{category}
        {category !== 'Todos' && <button type="button" aria-label={`Remover categoria ${category}`} onClick={() => remove(category)}><X size={13}/></button>}
      </span>)}
    </div>
    {open && <section className="category-filter-panel" id="category-filter-panel" aria-label="Configurar filtros de pings">
      <label htmlFor="ping-category-filter-search">Categorias e ocorrencias</label>
      <div className="category-filter-entry" onClick={() => inputRef.current?.focus()}>
        {selected.map((category) => <span className={`category-filter-chip ${category === 'Todos' ? 'category-filter-all' : ''}`} key={category}>
          {category === 'Todos' ? <Check size={13}/> : null}{category}
          {category !== 'Todos' && <button type="button" aria-label={`Remover categoria ${category}`} onClick={() => remove(category)}><X size={13}/></button>}
        </span>)}
        <input ref={inputRef} id="ping-category-filter-search" role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls="ping-category-filter-options" aria-activedescendant={suggestions.length ? `ping-category-filter-option-${activeSuggestion}` : undefined} value={query} onChange={(event) => { setQuery(event.target.value); setActiveSuggestion(0) }} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); chooseFirstMatch() } else if (event.key === 'ArrowDown' && suggestions.length) { event.preventDefault(); setActiveSuggestion((current) => (current + 1) % suggestions.length) } else if (event.key === 'ArrowUp' && suggestions.length) { event.preventDefault(); setActiveSuggestion((current) => (current - 1 + suggestions.length) % suggestions.length) } else if (event.key === 'Backspace' && !query && !selected.includes('Todos')) remove(selected[selected.length - 1]) }} placeholder="Digite para buscar ou escolher" autoComplete="off"/>
      </div>
      <button type="button" className={`category-filter-all-toggle ${selected.includes('Todos') ? 'is-selected' : ''}`} aria-pressed={selected.includes('Todos')} onClick={() => add('Todos')}><span>{selected.includes('Todos') && <Check size={14}/>}Todos</span><small>Mostrar todos os pings</small></button>
      {suggestions.length > 0 && <ul className="category-filter-suggestions" id="ping-category-filter-options" role="listbox" aria-label="Opcoes disponiveis">{suggestions.map((category, index) => <li key={category}><button type="button" role="option" id={`ping-category-filter-option-${index}`} aria-selected={activeSuggestion === index} onMouseEnter={() => setActiveSuggestion(index)} onClick={() => add(category)}><span>{category}</span><span>Adicionar</span></button></li>)}</ul>}
      {!suggestions.length && query && <p className="category-filter-no-match">Nenhuma categoria encontrada.</p>}
      <div className="category-filter-footer"><span>Combine categorias e tipos de ocorrencia.</span><button type="button" onClick={() => onChange(['Todos'])}>Limpar filtros</button></div>
    </section>}
  </div>
}
