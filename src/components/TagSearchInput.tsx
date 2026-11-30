import { useId, useState } from 'react'
import { Search, X } from 'lucide-react'

const normalizeText = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')

interface Props {
  id: string
  className: string
  label: string
  placeholder: string
  tags: string[]
  value: string
  suggestions: string[]
  onTagsChange: (tags: string[]) => void
  onValueChange: (value: string) => void
}

export default function TagSearchInput({ id, className, label, placeholder, tags, value, suggestions, onTagsChange, onValueChange }: Props) {
  const generatedId = useId()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const normalized = normalizeText(value.trim())
  const matches = normalized
    ? suggestions.filter((suggestion) => normalizeText(suggestion).includes(normalized) && !tags.some((tag) => normalizeText(tag) === normalizeText(suggestion))).slice(0, 5)
    : []

  const addTag = (tag: string) => {
    const cleaned = tag.trim().replace(/\s+/g, ' ')
    if (!cleaned || tags.some((item) => normalizeText(item) === normalizeText(cleaned))) {
      onValueChange('')
      return
    }
    onTagsChange([...tags, cleaned])
    onValueChange('')
    setActiveIndex(-1)
    setOpen(false)
  }

  return <div className={`tag-search ${className}`} role="search" aria-label={label}>
    <Search size={17} aria-hidden="true"/>
    <div className="tag-search-content">
      {tags.length > 0 && <div className="tag-search-tags" aria-label="Filtros ativos">{tags.map((tag) => <span className="search-tag" key={tag}><span>{tag}</span><button type="button" aria-label={`Remover filtro ${tag}`} onClick={() => onTagsChange(tags.filter((item) => item !== tag))}><X size={13}/></button></span>)}</div>}
      <input
        id={id}
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open && matches.length > 0}
        aria-controls={`${generatedId}-suggestions`}
        aria-activedescendant={open && activeIndex >= 0 && matches[activeIndex] ? `${generatedId}-option-${activeIndex}` : undefined}
        value={value}
        placeholder={tags.length ? 'Adicionar filtro…' : placeholder}
        onFocus={() => { setOpen(true); setActiveIndex(-1) }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(event) => { onValueChange(event.target.value); setOpen(true); setActiveIndex(-1) }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && matches.length) { event.preventDefault(); setOpen(true); setActiveIndex((index) => (index + 1) % matches.length) }
          else if (event.key === 'ArrowUp' && matches.length) { event.preventDefault(); setOpen(true); setActiveIndex((index) => (index - 1 + matches.length) % matches.length) }
          else if (event.key === 'Enter' && value.trim()) { event.preventDefault(); addTag(activeIndex >= 0 && matches[activeIndex] ? matches[activeIndex] : value) }
          else if (event.key === 'Backspace' && !value && tags.length) onTagsChange(tags.slice(0, -1))
          else if (event.key === 'Escape') setOpen(false)
        }}
      />
      {open && matches.length > 0 && <div className="tag-search-suggestions" id={`${generatedId}-suggestions`} role="listbox" aria-label="Sugestões de filtro">{matches.map((suggestion, index) => <button id={`${generatedId}-option-${index}`} type="button" role="option" aria-selected={index === activeIndex} key={suggestion} onMouseDown={(event) => { event.preventDefault(); addTag(suggestion) }}>{suggestion}</button>)}</div>}
    </div>
  </div>
}
