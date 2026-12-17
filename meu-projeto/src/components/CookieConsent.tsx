import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { Link } from 'react-router-dom'
import './CookieConsent.css'

const STORAGE_KEY = 'app.combate.cookie-consent.v1'

type CookieConsent = {
  essential: true
  analytics: boolean
  updatedAt: string
}

type CookieConsentContextValue = {
  consent: CookieConsent | null
  analytics: boolean
  setAnalytics: (analytics: boolean) => void
  saveConsent: (analytics: boolean) => string | null
  preferencesOpen: boolean
  openPreferences: () => void
  closePreferences: () => void
}

const CookieConsentContext = createContext<CookieConsentContextValue | null>(null)

function readCookieConsent(): CookieConsent | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (!saved) return null
    const value: unknown = JSON.parse(saved)
    if (
      typeof value !== 'object'
      || value === null
      || !('essential' in value)
      || value.essential !== true
      || !('analytics' in value)
      || typeof value.analytics !== 'boolean'
    ) return null
    return {
      essential: true,
      analytics: value.analytics,
      updatedAt: 'updatedAt' in value && typeof value.updatedAt === 'string'
        ? value.updatedAt
        : '',
    }
  } catch {
    return null
  }
}

export function CookieConsentProvider({ children }: { children: ReactNode }) {
  const [consent, setConsent] = useState<CookieConsent | null>(readCookieConsent)
  const [analytics, setAnalytics] = useState(false)
  const [preferencesOpen, setPreferencesOpen] = useState(false)

  useEffect(() => {
    function syncConsent() {
      setConsent(readCookieConsent())
    }
    window.addEventListener('storage', syncConsent)
    return () => {
      window.removeEventListener('storage', syncConsent)
    }
  }, [])

  function saveConsent(analytics: boolean) {
    const nextConsent: CookieConsent = {
      essential: true,
      analytics,
      updatedAt: new Date().toISOString(),
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(nextConsent))
      setConsent(nextConsent)
      setAnalytics(analytics)
      setPreferencesOpen(false)
      return null
    } catch (error) {
      return error instanceof Error
        ? `Não foi possível salvar sua preferência neste navegador: ${error.message}`
        : 'Não foi possível salvar sua preferência neste navegador.'
    }
  }

  function openPreferences() {
    setAnalytics(consent?.analytics ?? false)
    setPreferencesOpen(true)
  }

  const value: CookieConsentContextValue = {
    consent,
    analytics,
    setAnalytics,
    saveConsent,
    preferencesOpen,
    openPreferences,
    closePreferences: () => setPreferencesOpen(false),
  }

  return <CookieConsentContext.Provider value={value}>{children}</CookieConsentContext.Provider>
}

function useCookieConsent() {
  const context = useContext(CookieConsentContext)
  if (!context) throw new Error('useCookieConsent deve ser usado dentro de CookieConsentProvider.')
  return context
}

export function CookiePreferencesButton() {
  const { openPreferences } = useCookieConsent()
  return (
    <button className="cookie-preferences-link" onClick={openPreferences} type="button">
      Preferências de cookies
    </button>
  )
}

export function CookieBanner() {
  const {
    consent,
    analytics,
    setAnalytics,
    saveConsent,
    preferencesOpen,
    openPreferences,
    closePreferences,
  } = useCookieConsent()
  const [error, setError] = useState<string | null>(null)
  const dialogRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    if (!preferencesOpen || !dialogRef.current) return
    const dialog = dialogRef.current
    const previousFocus = document.activeElement
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ))
    focusable()[0]?.focus()

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closePreferences()
        return
      }
      if (event.key !== 'Tab') return
      const elements = focusable()
      if (elements.length === 0) return
      const first = elements[0]
      const last = elements[elements.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      if (previousFocus instanceof HTMLElement && document.contains(previousFocus)) {
        previousFocus.focus()
      }
    }
  }, [closePreferences, preferencesOpen])

  function choose(allowAnalytics: boolean) {
    setError(saveConsent(allowAnalytics))
  }

  function savePreferences(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    choose(analytics)
  }

  return (
    <>
      {!consent && !preferencesOpen && (
        <aside aria-label="Preferências de cookies" className="cookie-banner" role="region">
          <div className="cookie-banner-copy">
            <h2>Privacidade e cookies</h2>
            <p>
              Usamos armazenamento essencial para autenticação e para guardar sua escolha de cookies.
              Analytics opcional só será ativado após seu consentimento.{' '}
              <Link to="/cookies">Leia a política de cookies</Link>.
            </p>
            {error && <p className="cookie-error" role="alert">{error}</p>}
          </div>
          <div className="cookie-banner-actions">
            <button onClick={() => choose(true)} type="button">Aceitar Todos</button>
            <button onClick={() => choose(false)} type="button">Apenas Essenciais</button>
            <button onClick={openPreferences} type="button">Personalizar</button>
          </div>
        </aside>
      )}
      {preferencesOpen && (
        <div className="cookie-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closePreferences()
        }}>
          <section
            aria-labelledby="cookie-preferences-title"
            aria-modal="true"
            className="cookie-modal"
            ref={dialogRef}
            role="dialog"
          >
            <button
              aria-label="Fechar preferências de cookies"
              className="cookie-modal-close"
              onClick={closePreferences}
              type="button"
            >
              ×
            </button>
            <h2 id="cookie-preferences-title">Personalizar cookies</h2>
            <p>Cookies essenciais são necessários para autenticação e não podem ser desativados.</p>
            <form onSubmit={savePreferences}>
              <label className="cookie-category">
                <span>
                  <strong>Essenciais</strong>
                  <small>Sessão e preferência de consentimento.</small>
                </span>
                <input aria-label="Cookies essenciais sempre ativos" checked disabled type="checkbox" />
              </label>
              <label className="cookie-category">
                <span>
                  <strong>Analytics (opcional)</strong>
                  <small>Estatísticas de uso, se disponíveis, para melhorar o serviço.</small>
                </span>
                <input
                  checked={analytics}
                  onChange={(event) => setAnalytics(event.target.checked)}
                  type="checkbox"
                />
              </label>
              {error && <p className="cookie-error" role="alert">{error}</p>}
              <footer>
                <button className="cookie-secondary-button" onClick={() => choose(false)} type="button">
                  Apenas Essenciais
                </button>
                <button type="submit">Salvar preferências</button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </>
  )
}
