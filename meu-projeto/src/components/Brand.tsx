import { Link } from 'react-router-dom'

type BrandProps = {
  compact?: boolean
  linked?: boolean
}

export function Brand({ compact = false, linked = false }: BrandProps) {
  const content = (
    <>
      <svg className="brand-mark" viewBox="0 0 92 76" role="img" aria-label="OC">
        <path
          d="M33 7h20l14 14v18L53 53H33L19 39V21L33 7Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinejoin="round"
        />
        <path
          d="M59 23h10l14 14v18L69 69H49L35 55"
          fill="none"
          stroke="currentColor"
          strokeWidth="9"
          strokeLinejoin="round"
        />
      </svg>
      {!compact && <span className="brand-name">COMBAT CONTROL</span>}
    </>
  )

  if (linked) {
    return (
      <Link aria-label="Combat Control" className="brand" to="/">
        {content}
      </Link>
    )
  }

  return <div className="brand">{content}</div>
}

export function SplashScreen() {
  return (
    <main className="splash-screen flex min-h-screen items-center justify-center">
      <div className="splash-content">
        <Brand compact />
        <p>Gestão e combate lado a lado</p>
      </div>
    </main>
  )
}
