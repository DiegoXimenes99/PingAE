import { useEffect, useRef } from 'react'
import { Check, X } from 'lucide-react'

export interface ToastItem { id: number; text: string }
export default function Toast({ item, onClose }: { item: ToastItem; onClose: () => void }) {
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    const timer = window.setTimeout(() => closeRef.current(), 4200)
    return () => window.clearTimeout(timer)
  }, [item.id])

  return <article className="toast-item" role="status">
    <span className="toast-item-icon"><Check size={17}/></span><p className="toast-item-copy">{item.text}</p><button type="button" aria-label="Fechar aviso" onClick={onClose}><X size={16}/></button><i className="toast-item-timer" aria-hidden="true"/>
  </article>
}
