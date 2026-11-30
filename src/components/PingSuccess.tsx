import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

export default function PingSuccess({ message, onClose }: { message: string; onClose: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const exitTimer = window.setTimeout(() => setLeaving(true), 4700)
    const closeTimer = window.setTimeout(() => closeRef.current(), 4950)
    return () => { window.clearTimeout(exitTimer); window.clearTimeout(closeTimer) }
  }, [message])

  return <section className={`ping-success-card ${leaving ? 'ping-success-leaving' : ''}`} role="status" aria-live="polite">
    <div className="ping-success-mark" role="img" aria-label="Ping publicado com sucesso">
      <span className="ping-success-burst" aria-hidden="true"/>
      <svg viewBox="0 0 72 72" aria-hidden="true"><circle className="ping-success-circle" cx="36" cy="36" r="29"/><path className="ping-success-check" d="m22 36 9 9 19-20"/></svg>
    </div>
    <div className="ping-success-copy"><strong>Ping publicado!</strong><span>{message}</span></div>
    <button type="button" onClick={onClose} aria-label="Fechar confirmação"><X size={17}/></button>
  </section>
}
