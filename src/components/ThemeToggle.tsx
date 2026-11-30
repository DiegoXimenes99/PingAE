import type { MouseEvent as ReactMouseEvent } from 'react'

type Theme = 'light' | 'dark'

interface Props {
  dark: boolean
  onToggle: (event: ReactMouseEvent<HTMLButtonElement>) => void
  className?: string
}

export default function ThemeToggle({ dark, onToggle, className = '' }: Props) {
  const nextTheme: Theme = dark ? 'light' : 'dark'
  return <button type="button" className={`theme-toggle ${dark ? 'theme-toggle-dark' : ''} ${className}`} aria-label={`Ativar modo ${nextTheme === 'dark' ? 'escuro' : 'claro'}`} title={`Ativar modo ${nextTheme === 'dark' ? 'escuro' : 'claro'}`} aria-pressed={dark} onClick={onToggle}>
    <span className="theme-toggle-icon" aria-hidden="true"><svg className="theme-toggle-glyph" viewBox="0 0 24 24"><circle className="theme-sun-core" cx="12" cy="12" r="6"/><g className="theme-sun-rays"><path d="M12 2v2M12 20v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></g><circle className="theme-moon-cutout" cx="16" cy="8" r="5.5"/></svg></span>
  </button>
}
