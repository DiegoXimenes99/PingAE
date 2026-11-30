import { useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, PencilLine, X } from 'lucide-react'
import { occurrenceOptions } from '../lib/pingTypes'

interface Props { value: string; onChange: (value: string) => void }
interface PickerOption { id: string; label: string; custom?: boolean }

export default function OccurrencePicker({ value, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const normalized = value.trim().toLocaleLowerCase('pt-BR')
  const options = useMemo<PickerOption[]>(() => {
    const matches: PickerOption[] = occurrenceOptions.filter((option) => !normalized || option.label.toLocaleLowerCase('pt-BR').includes(normalized))
    const isExact = occurrenceOptions.some((option) => option.label.toLocaleLowerCase('pt-BR') === normalized)
    return normalized && !isExact
      ? [...matches, { id: '__custom__', label: `Usar “${value.trim()}”`, custom: true }]
      : matches
  }, [normalized, value])

  const choose = (label: string) => {
    onChange(label)
    setOpen(false)
  }

  return <div className="occurrence-picker">
    {value.trim() && !open ? <div className="occurrence-selected-tag"><span><Check size={17} aria-hidden="true"/>{value}</span><button type="button" aria-label={`Alterar ocorrência: ${value}`} onClick={() => { onChange(''); setOpen(true); window.setTimeout(() => inputRef.current?.focus(), 0) }}>Alterar<X size={15}/></button></div> : <div className="occurrence-input-wrap">
      <PencilLine size={17} aria-hidden="true"/>
      <input
        ref={inputRef}
        role="combobox"
        aria-label="O que está acontecendo?"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls="ping-occurrence-options"
        aria-activedescendant={open && options[activeIndex] ? `occurrence-option-${options[activeIndex].id}` : undefined}
        value={value}
        maxLength={80}
        onFocus={() => { setOpen(true); setActiveIndex(0) }}
        onChange={(event) => { onChange(event.target.value); setOpen(true); setActiveIndex(0) }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && options.length) { event.preventDefault(); setOpen(true); setActiveIndex((index) => (index + 1) % options.length) }
          else if (event.key === 'ArrowUp' && options.length) { event.preventDefault(); setOpen(true); setActiveIndex((index) => (index - 1 + options.length) % options.length) }
          else if (event.key === 'Enter' && open && options[activeIndex]) { event.preventDefault(); event.stopPropagation(); choose(options[activeIndex].custom ? value.trim() : options[activeIndex].label) }
          else if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false) }
        }}
        placeholder="Digite a ocorrência ou selecione uma opção"
      />
      <ChevronDown size={17} aria-hidden="true"/>
    </div>}
    {open && <div className="occurrence-option-list" id="ping-occurrence-options" role="listbox" aria-label="Ocorrências disponíveis">
      {options.length ? options.map((option, index) => <div
        id={`occurrence-option-${option.id}`}
        className={`occurrence-option ${index === activeIndex ? 'occurrence-option-active' : ''} ${option.custom ? 'occurrence-option-custom' : ''}`}
        key={option.id}
        role="option"
        aria-selected={index === activeIndex}
        onMouseEnter={() => setActiveIndex(index)}
        onMouseDown={(event) => { event.preventDefault(); choose(option.custom ? value.trim() : option.label) }}
      ><span>{option.custom ? <PencilLine size={15}/> : null}{option.label}</span>{!option.custom && <Check size={15} aria-hidden="true"/>}</div>) : <p className="occurrence-no-match">Digite sua própria ocorrência.</p>}
      <small>Escolha uma opção ou continue digitando para usar seu próprio texto.</small>
    </div>}
  </div>
}
