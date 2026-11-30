const pointerByButton = new WeakMap<HTMLButtonElement, { x: number; y: number }>()
const rippleTimers = new WeakMap<HTMLButtonElement, number>()

function findButton(target: EventTarget | null) {
  return target instanceof Element ? target.closest('button') : null
}

function prepareRipple(button: HTMLButtonElement) {
  if (!button.classList.contains('button-ripple-host') && !button.classList.contains('button-ripple-positioned')) {
    button.classList.add(window.getComputedStyle(button).position === 'static' ? 'button-ripple-host' : 'button-ripple-positioned')
  }
}

document.addEventListener('pointermove', (event) => {
  const button = findButton(event.target)
  if (!button || button.disabled) return
  prepareRipple(button)
  const bounds = button.getBoundingClientRect()
  button.style.setProperty('--ripple-x', `${event.clientX - bounds.left}px`)
  button.style.setProperty('--ripple-y', `${event.clientY - bounds.top}px`)
}, true)

document.addEventListener('pointerdown', (event) => {
  const button = findButton(event.target)
  if (!button || button.disabled) return
  prepareRipple(button)
  const bounds = button.getBoundingClientRect()
  pointerByButton.set(button, { x: event.clientX - bounds.left, y: event.clientY - bounds.top })
}, true)

document.addEventListener('click', (event) => {
  const button = findButton(event.target)
  if (!button || button.disabled || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const bounds = button.getBoundingClientRect()
  const pointer = pointerByButton.get(button)
  pointerByButton.delete(button)
  const x = pointer?.x ?? bounds.width / 2
  const y = pointer?.y ?? bounds.height / 2
  const farthestX = Math.max(x, bounds.width - x)
  const farthestY = Math.max(y, bounds.height - y)
  const previousTimer = rippleTimers.get(button)
  if (previousTimer) window.clearTimeout(previousTimer)
  button.style.setProperty('--ripple-x', `${x}px`)
  button.style.setProperty('--ripple-y', `${y}px`)
  button.style.setProperty('--ripple-radius', `${Math.hypot(farthestX, farthestY)}px`)
  button.classList.remove('button-ripple-active')
  void button.offsetWidth
  button.classList.add('button-ripple-active')
  rippleTimers.set(button, window.setTimeout(() => {
    button.classList.remove('button-ripple-active')
    rippleTimers.delete(button)
  }, 680))
}, true)
