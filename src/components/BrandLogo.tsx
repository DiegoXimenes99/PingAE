import logoImage from '../assets/ping-rj-logo.png'

interface Props { className?: string; alt?: string }

export default function BrandLogo({ className = '', alt = 'PingAE' }: Props) {
  return <span className={`brand-logo-crop ${className}`} aria-hidden={alt ? undefined : true}>
    <img src={logoImage} alt={alt} draggable={false}/>
  </span>
}
