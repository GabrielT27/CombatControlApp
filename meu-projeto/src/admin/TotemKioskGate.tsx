import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth, getRoleHome } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import {
  disableTotemKiosk,
  getTotemKioskOwnerId,
  TOTEM_KIOSK_PATH,
  TOTEM_KIOSK_UNLOCK_KEY,
} from '../lib/totemKiosk'
import { SplashScreen } from '../components/Brand'
import './TotemKioskGate.css'

function isOperatorRole(role: string | undefined) {
  return role === 'dono' || role === 'professor'
}

function messageFromError(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível iniciar o login com Google.'
}

export function TotemKioskGate() {
  const { session, profile, loading } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const ownerId = getTotemKioskOwnerId()
  const [unlockError, setUnlockError] = useState<string | null>(null)
  const [unlocking, setUnlocking] = useState(false)

  useEffect(() => {
    const pendingUnlock = window.sessionStorage.getItem(TOTEM_KIOSK_UNLOCK_KEY)
    if (!ownerId || !pendingUnlock || loading) return

    const searchParams = new URLSearchParams(location.search)
    const hashParams = new URLSearchParams(location.hash.slice(1))
    const callbackError = searchParams.get('error_description')
      ?? searchParams.get('error')
      ?? hashParams.get('error_description')
      ?? hashParams.get('error')
    const isAuthCallback = Boolean(
      callbackError
      || searchParams.has('code')
      || hashParams.has('access_token'),
    )
    if (!isAuthCallback) return

    window.sessionStorage.removeItem(TOTEM_KIOSK_UNLOCK_KEY)
    if (callbackError) {
      setUnlockError(callbackError)
      navigate(TOTEM_KIOSK_PATH, { replace: true })
      return
    }

    const accountMatches = session?.user.id === ownerId
      && session.user.app_metadata.provider === 'google'
      && profile?.id === ownerId
      && profile.ativo
      && isOperatorRole(profile.role)
    if (!accountMatches || !profile) {
      setUnlockError('A conta Google não corresponde ao responsável que iniciou o modo quiosque.')
      navigate(TOTEM_KIOSK_PATH, { replace: true })
      return
    }

    disableTotemKiosk()
    navigate(getRoleHome(profile.role), { replace: true })
  }, [loading, location.hash, location.search, navigate, ownerId, profile, session])

  async function requestGoogleUnlock() {
    setUnlockError(null)
    setUnlocking(true)
    try {
      window.sessionStorage.setItem(TOTEM_KIOSK_UNLOCK_KEY, crypto.randomUUID())
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
          queryParams: { prompt: 'select_account' },
        },
      })
      if (error) throw error
    } catch (error) {
      window.sessionStorage.removeItem(TOTEM_KIOSK_UNLOCK_KEY)
      setUnlockError(messageFromError(error))
      setUnlocking(false)
    }
  }

  if (!ownerId) return <Navigate replace to="/totem" />
  if (loading) return <SplashScreen />

  const accountMatches = session?.user.id === ownerId
    && profile?.id === ownerId
    && profile.ativo
    && isOperatorRole(profile.role)

  if (!accountMatches) {
    return (
      <main className="totem-kiosk-locked">
        <section>
          <p className="totem-kiosk-eyebrow">MODO QUIOSQUE</p>
          <h1>Totem bloqueado</h1>
          <p>Entre com a conta Google do responsável que iniciou o quiosque para liberar o painel.</p>
          {unlockError && <p className="totem-kiosk-error" role="alert">{unlockError}</p>}
          <button disabled={unlocking} onClick={() => void requestGoogleUnlock()} type="button">
            {unlocking ? 'Conectando ao Google…' : 'Entrar com Google'}
          </button>
        </section>
      </main>
    )
  }

  return (
    <div className="totem-kiosk-layout">
      <header className="totem-kiosk-toolbar">
        <div>
          <p className="totem-kiosk-eyebrow">APP.COMBATE</p>
          <strong>Modo quiosque ativo</strong>
        </div>
        <button disabled={unlocking} onClick={() => void requestGoogleUnlock()} type="button">
          {unlocking ? 'Conectando ao Google…' : 'Liberar painel com Google'}
        </button>
      </header>
      {unlockError && <p className="totem-kiosk-error" role="alert">{unlockError}</p>}
      <main className="totem-kiosk-content">
        <Outlet />
      </main>
    </div>
  )
}
