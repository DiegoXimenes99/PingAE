import type { CSSProperties } from 'react'

type AvatarProps = {
  name: string
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  shape?: 'circle' | 'squircle'
  presence?: boolean
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'P'
  return `${parts[0][0]}${parts.length > 1 ? parts[parts.length - 1][0] : ''}`.toLocaleUpperCase('pt-BR')
}

function getHue(name: string) {
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.codePointAt(0)!) >>> 0
  return 28 + hash % 70
}

export default function Avatar({ name, size = 'md', shape = 'circle', presence = false }: AvatarProps) {
  const displayName = name.trim() || 'Pessoa da comunidade'
  const style = { '--avatar-hue': getHue(displayName) } as CSSProperties

  return <span className={`community-avatar avatar-${size} avatar-${shape}`} style={style} role="img" aria-label={`Avatar de ${displayName}`}>
    <span className="community-avatar-initials" aria-hidden="true">{getInitials(displayName)}</span>
    {presence && <span className="community-avatar-presence" aria-label="Online"/>}
  </span>
}
