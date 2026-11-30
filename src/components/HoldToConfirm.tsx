import { forwardRef, useEffect, useRef, useState } from 'react'

interface Props {
  label: string
  holdingLabel: string
  completedLabel: string
  instruction: string
  onConfirm: () => void
}

const HOLD_DURATION = 1500

const HoldToConfirm = forwardRef<HTMLButtonElement, Props>(function HoldToConfirm(
  { label, holdingLabel, completedLabel, instruction, onConfirm },
  forwardedRef,
) {
  const [progress, setProgress] = useState(0)
  const [hintVisible, setHintVisible] = useState(false)
  const [completed, setCompleted] = useState(false)
  const activeRef = useRef(false)
  const completedRef = useRef(false)
  const startedAtRef = useRef(0)
  const frameRef = useRef<number | null>(null)
  const hintTimerRef = useRef<number | null>(null)
  const onConfirmRef = useRef(onConfirm)

  useEffect(() => {
    onConfirmRef.current = onConfirm
  }, [onConfirm])

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current)
  }, [])

  const stopFrame = () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current)
    frameRef.current = null
  }

  const rewind = () => {
    if (!activeRef.current || completedRef.current) return
    activeRef.current = false
    stopFrame()
    setProgress(0)
    setHintVisible(true)
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current)
    hintTimerRef.current = window.setTimeout(() => setHintVisible(false), 1400)
  }

  const finish = () => {
    if (!activeRef.current || completedRef.current) return
    activeRef.current = false
    completedRef.current = true
    stopFrame()
    setProgress(1)
    setCompleted(true)
    onConfirmRef.current()
  }

  const advance = (now: number) => {
    if (!activeRef.current) return
    const next = Math.min((now - startedAtRef.current) / HOLD_DURATION, 1)
    setProgress(next)
    if (next >= 1) finish()
    else frameRef.current = requestAnimationFrame(advance)
  }

  const begin = () => {
    if (activeRef.current || completedRef.current) return
    if (hintTimerRef.current !== null) window.clearTimeout(hintTimerRef.current)
    setHintVisible(false)
    activeRef.current = true
    startedAtRef.current = performance.now()
    frameRef.current = requestAnimationFrame(advance)
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    begin()
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== ' ' && event.key !== 'Enter') return
    event.preventDefault()
    if (!event.repeat) begin()
  }

  const text = completed ? completedLabel : activeRef.current ? holdingLabel : label
  const style = {
    '--hold-progress': progress,
    '--hold-percent': `${progress * 100}%`,
  } as React.CSSProperties

  return <button
    ref={forwardedRef}
    type="button"
    className={`confirm-submit confirm-submit-danger hold-to-confirm${completed ? ' is-complete' : ''}`}
    style={style}
    aria-describedby="hold-to-confirm-instruction"
    aria-keyshortcuts="Space Enter"
    onPointerDown={handlePointerDown}
    onPointerUp={rewind}
    onPointerCancel={rewind}
    onLostPointerCapture={rewind}
    onKeyDown={handleKeyDown}
    onKeyUp={(event) => {
      if (event.key === ' ' || event.key === 'Enter') rewind()
    }}
    onBlur={rewind}
    onContextMenu={(event) => event.preventDefault()}
    onClick={(event) => event.preventDefault()}
  >
    <span className="hold-to-confirm-fill" aria-hidden="true" />
    <span className="hold-to-confirm-label">{text}</span>
    <span className="hold-to-confirm-label hold-to-confirm-label-filled" aria-hidden="true">{text}</span>
    <span id="hold-to-confirm-instruction" className="visually-hidden">{instruction}</span>
    <span className="visually-hidden" role="status" aria-live="polite">
      {completed ? completedLabel : hintVisible ? 'Soltou antes da confirmação. Segure até completar.' : ''}
    </span>
  </button>
})

export default HoldToConfirm
