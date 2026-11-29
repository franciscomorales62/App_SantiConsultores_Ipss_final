import logoBlanco from '../assets/marca/logo_blanco.png'
import logoAzul from '../assets/marca/logo_azul.png'
import logoEsloganBlanco from '../assets/marca/logo_slogan_blanco.png'
import logoEsloganAzul from '../assets/marca/logo_slogan_azul.png'

const LOGOS = {
  blanco: logoBlanco,
  azul: logoAzul,
  'eslogan-blanco': logoEsloganBlanco,
  'eslogan-azul': logoEsloganAzul,
}

/**
 * Logotipo de Santi Consultores, tomado del manual de identidad corporativa 2025.
 * Solo se usan las variantes del manual: azul #087AAB o negativa en blanco.
 */
export function LogoMarca({ variante = 'azul', className = '' }: { variante?: keyof typeof LOGOS; className?: string }) {
  return <img src={LOGOS[variante]} alt="Santi Consultores" className={`logo-marca ${className}`} />
}

export function Flecha() {
  return (
    <svg className="flecha" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <path d="M3 8h10M9 4l4 4-4 4" />
    </svg>
  )
}
