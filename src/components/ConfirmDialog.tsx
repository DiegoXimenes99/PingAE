import { useEffect, useRef } from 'react'
import { AlertTriangle, BadgeCheck, X } from 'lucide-react'
import HoldToConfirm from './HoldToConfirm'

interface Props {
  title: string
  description: string
  confirmLabel: string
  tone: 'danger' | 'primary'
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({ title, description, confirmLabel, tone, onConfirm, onCancel }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    cancelRef.current?.focus()

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancel()
      } else if (event.key === 'Tab') {
        const first = cancelRef.current
        const last = confirmRef.current
        if (!first || !last) return
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [onCancel])

  return <div className="confirm-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel() }}>
    <section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-description">
      <button type="button" className="confirm-close" aria-label="Cancelar" onClick={onCancel}><X size={19}/></button>
      <div className={`confirm-icon confirm-icon-${tone}`}>{tone === 'danger' ? <AlertTriangle size={22}/> : <BadgeCheck size={22}/>}</div>
      <p className="confirm-eyebrow">PingAE <span>·</span> CONFIRMAÇÃO</p>
      <h2 id="confirm-title">{title}</h2>
      <p id="confirm-description">{description}</p>
      <div className="confirm-actions">
        <button type="button" className="confirm-cancel" ref={cancelRef} onClick={onCancel}>Cancelar</button>
        {tone === 'danger' ? <HoldToConfirm
          ref={confirmRef}
          label={confirmLabel}
          holdingLabel="Continue segurando…"
          completedLabel="Excluindo…"
          instruction="Mantenha pressionado por um segundo e meio para confirmar a exclusão. Também funciona mantendo Espaço ou Enter pressionado."
          onConfirm={onConfirm}
        /> : <button type="button" className={`confirm-submit confirm-submit-${tone}`} ref={confirmRef} onClick={onConfirm}>{confirmLabel}</button>}
      </div>
    </section>
  </div>
}
