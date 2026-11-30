export const PING_COLORS = [
  { value: '#267A57', label: 'Verde mata' },
  { value: '#2673A5', label: 'Azul oceano' },
  { value: '#B74C3D', label: 'Vermelho telha' },
  { value: '#C08A22', label: 'Âmbar' },
  { value: '#7556A6', label: 'Roxo' },
  { value: '#B74D83', label: 'Rosa' },
  { value: '#536577', label: 'Ardósia' },
  { value: '#292A28', label: 'Preto piano' },
] as const

export const DEFAULT_PING_COLOR = PING_COLORS[0].value
const validColors = new Set<string>(PING_COLORS.map((color) => color.value))

export function safePingColor(color: string | null | undefined) {
  const normalized = color?.toUpperCase()
  return normalized && validColors.has(normalized) ? normalized : DEFAULT_PING_COLOR
}
