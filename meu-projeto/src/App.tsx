import { lazy, Suspense, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, getRoleHome, useAuth } from './auth/AuthProvider'
import { Brand, SplashScreen } from './components/Brand'
import { CookieBanner, CookieConsentProvider } from './components/CookieConsent'
import { getErrorMessage } from './lib/errors'
import { supabase } from './lib/supabase'
import { getTotemKioskOwnerId, TOTEM_KIOSK_PATH } from './lib/totemKiosk'
import './App.css'

const LoginPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.LoginPage })))
const SignupPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.SignupPage })))
const AcceptInvitePage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.AcceptInvitePage })))
const LegalPage = lazy(() => import('./pages/LegalPages').then((module) => ({ default: module.LegalPage })))
const SuperAdminPage = lazy(() => import('./admin/SuperAdminPage').then((module) => ({ default: module.SuperAdminPage })))
const InviteStudentPage = lazy(() => import('./admin/AdminPages').then((module) => ({ default: module.InviteStudentPage })))
const AdminShell = lazy(() => import('./admin/AdminShell').then((module) => ({ default: module.AdminShell })))
const AdminDashboardPage = lazy(() => import('./admin/AdminDashboard').then((module) => ({ default: module.AdminDashboardPage })))
const AdminFinancePage = lazy(() => import('./admin/AdminFinance').then((module) => ({ default: module.AdminFinancePage })))
const AdminStudentsPage = lazy(() => import('./admin/AdminStudents').then((module) => ({ default: module.AdminStudentsPage })))
const AdminStudentRecordPage = lazy(() => import('./admin/AdminStudents').then((module) => ({ default: module.AdminStudentRecordPage })))
const AdminClassesPage = lazy(() => import('./admin/AdminClasses').then((module) => ({ default: module.AdminClassesPage })))
const AdminGraduationPage = lazy(() => import('./admin/AdminGraduation').then((module) => ({ default: module.AdminGraduationPage })))
const AdminAnnouncementsPage = lazy(() => import('./admin/AdminContentSettings').then((module) => ({ default: module.AdminAnnouncementsPage })))
const AdminSettingsPage = lazy(() => import('./admin/AdminContentSettings').then((module) => ({ default: module.AdminSettingsPage })))
const AdminTotemPage = lazy(() => import('./admin/AdminTotemPage').then((module) => ({ default: module.AdminTotemPage })))
const TotemKioskGate = lazy(() => import('./admin/TotemKioskGate').then((module) => ({ default: module.TotemKioskGate })))
const RoundTimerPage = lazy(() => import('./student/RoundTimer').then((module) => ({ default: module.RoundTimerPage })))
const StudentAgenda = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentAgenda })))
const StudentAnnouncements = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentAnnouncements })))
const StudentHome = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentHome })))
const StudentProfile = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentProfile })))
const StudentShell = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentShell })))

function PageSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<SplashScreen />}>{children}</Suspense>
}

type InviteCandidate = {
  outcome: string
  invite_token: string | null
  ct_id: string | null
  ct_nome: string | null
  invite_role: string | null
  invite_nome: string | null
  requires_transfer_confirmation: boolean
  current_ct_nome: string | null
}

function AccountOnboarding({
  initialCandidates,
  existingProfile,
  onDismiss,
}: {
  initialCandidates?: InviteCandidate[]
  existingProfile?: { nome: string; role: string } | null
  onDismiss?: () => void
}) {
  const { refreshProfile, session } = useAuth()
  const navigate = useNavigate()
  const [screen, setScreen] = useState<'checking' | 'options' | 'invite' | 'create' | 'choose' | 'confirm-transfer' | 'error'>(
    initialCandidates ? 'choose' : 'checking',
  )
  const [candidates, setCandidates] = useState<InviteCandidate[]>(initialCandidates ?? [])
  const [selectedCandidate, setSelectedCandidate] = useState<InviteCandidate | null>(null)
  const [name, setName] = useState('')
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function processClaim(token: string | null = null) {
    setBusy(true)
    setError(null)
    try {
      const { data, error: claimError } = await supabase.rpc('claim_my_invite', {
        p_invite_token: token,
      })
      if (claimError) throw claimError
      const result = data[0]
      if (!result) throw new Error('A verificação do convite não retornou um resultado.')

      if (result.outcome === 'claimed') {
        const profile = await refreshProfile(session?.user.id)
        if (!profile) throw new Error('O convite foi vinculado, mas o perfil não pôde ser carregado.')
        onDismiss?.()
        navigate(getRoleHome(profile.role), { replace: true })
        return
      }
      if (result.outcome === 'none') {
        setScreen('options')
        return
      }
      if (result.outcome === 'profile_exists') {
        const profile = await refreshProfile(session?.user.id)
        if (profile) {
          onDismiss?.()
          navigate(getRoleHome(profile.role), { replace: true })
          return
        }
        throw new Error('Sua conta já possui um perfil, mas ele não pôde ser carregado.')
      }
      if (result.outcome === 'choose' || result.outcome === 'confirm_transfer') {
        const available = data.filter((candidate) => candidate.invite_token && candidate.ct_id)
        if (available.length === 0) throw new Error('Não foi possível carregar os convites disponíveis.')
        setCandidates(available)
        setScreen('choose')
        return
      }
      throw new Error('O Supabase retornou um estado de convite desconhecido.')
    } catch (claimError) {
      setError(getErrorMessage(claimError, 'Não foi possível verificar o convite.'))
      setScreen('error')
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (initialCandidates || existingProfile) return
    let active = true
    void (async () => {
      setBusy(true)
      try {
        const { data, error: claimError } = await supabase.rpc('claim_my_invite', {
          p_invite_token: null,
        })
        if (claimError) throw claimError
        if (!active) return
        const result = data[0]
        if (!result) throw new Error('A verificação do convite não retornou um resultado.')
        if (result.outcome === 'claimed') {
          const profile = await refreshProfile(session?.user.id)
          if (!active) return
          if (!profile) throw new Error('O convite foi vinculado, mas o perfil não pôde ser carregado.')
          navigate(getRoleHome(profile.role), { replace: true })
        } else if (result.outcome === 'none') {
          setScreen('options')
        } else if (result.outcome === 'profile_exists') {
          const profile = await refreshProfile(session?.user.id)
          if (!active) return
          if (!profile) throw new Error('Sua conta já possui um perfil, mas ele não pôde ser carregado.')
          navigate(getRoleHome(profile.role), { replace: true })
        } else if (result.outcome === 'choose' || result.outcome === 'confirm_transfer') {
          const available = data.filter((candidate) => candidate.invite_token && candidate.ct_id)
          if (available.length === 0) throw new Error('Não foi possível carregar os convites disponíveis.')
          setCandidates(available)
          setScreen('choose')
        } else {
          throw new Error('Esta conta já está vinculada a um CT e não pode reivindicar o convite automaticamente.')
        }
      } catch (claimError) {
        if (!active) return
        setError(getErrorMessage(claimError, 'Não foi possível verificar o convite.'))
        setScreen('error')
      } finally {
        if (active) setBusy(false)
      }
    })()
    return () => { active = false }
  }, [existingProfile, initialCandidates, navigate, refreshProfile, session?.user.id])

  async function createCt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const { error: createError } = await supabase.rpc('create_my_ct', {
        p_nome: name.trim(),
        p_aceite_dos_termos: acceptedTerms,
      })
      if (createError) throw createError
      const profile = await refreshProfile(session?.user.id)
      if (!profile) throw new Error('O CT foi criado, mas o perfil não pôde ser carregado.')
      navigate(getRoleHome(profile.role), { replace: true })
    } catch (createError) {
      setError(getErrorMessage(createError, 'Não foi possível criar o CT.'))
    } finally {
      setBusy(false)
    }
  }

  if (screen === 'checking') return <SplashScreen />

  return (
    <main className="auth-page flex min-h-screen items-center justify-center px-5">
      <section className="auth-panel onboarding-panel">
        <Brand compact />
        {existingProfile ? (
          <>
            <h1 className="auth-title">Convite para outro CT</h1>
            <p className="auth-description">
              {`Sua conta já está como ${existingProfile.role} em ${candidates[0]?.current_ct_nome ?? 'outro CT'}.`}
              {' A transferência só é permitida porque esse CT está vazio e foi criado junto com a conta.'}
            </p>
          </>
        ) : (
          <>
            <h1 className="auth-title">Vamos configurar seu acesso</h1>
            <p className="auth-description">
              Nenhum perfil foi vinculado a {session?.user.email ?? 'esta conta'}.
            </p>
          </>
        )}

        {screen === 'options' && (
          <div className="onboarding-options">
            <button className="onboarding-option" onClick={() => setScreen('invite')} type="button">
              <strong>Sou aluno ou professor</strong>
              <span>Tenho vínculo com um CT e preciso de um convite.</span>
            </button>
            <button className="onboarding-option" onClick={() => setScreen('create')} type="button">
              <strong>Criar meu CT</strong>
              <span>Quero começar um centro de treinamento.</span>
            </button>
          </div>
        )}

        {screen === 'invite' && (
          <div className="onboarding-detail">
            <p>
              Peça ao gestor do seu CT para enviar um convite para:
              <strong>{` ${session?.user.email ?? 'e-mail não disponível'}`}</strong>
            </p>
            <button className="primary-button auth-submit" onClick={() => void processClaim()} type="button">
              Verificar convite
            </button>
            <button className="text-button" onClick={() => setScreen('options')} type="button">Voltar</button>
          </div>
        )}

        {screen === 'create' && (
          <form className="auth-form" onSubmit={(event) => void createCt(event)}>
            <label className="field-label" htmlFor="onboarding-ct-name">Nome do CT</label>
            <input
              className="auth-input"
              id="onboarding-ct-name"
              maxLength={120}
              minLength={2}
              onChange={(event) => setName(event.target.value)}
              required
              value={name}
            />
            <label className="onboarding-terms">
              <input
                checked={acceptedTerms}
                onChange={(event) => setAcceptedTerms(event.target.checked)}
                required
                type="checkbox"
              />
              <span>Li e aceito os <a href="/termos" rel="noreferrer" target="_blank">termos de uso</a>.</span>
            </label>
            <button className="primary-button auth-submit" disabled={busy || !acceptedTerms} type="submit">
              {busy ? 'Criando…' : 'Criar CT'}
            </button>
            <button className="text-button" onClick={() => setScreen('options')} type="button">Voltar</button>
          </form>
        )}

        {screen === 'choose' && (
          <div className="onboarding-options">
            <p className="auth-description">
              {existingProfile
                ? 'Selecione o convite que deseja aceitar. Seu perfil atual será substituído e o CT vazio permanecerá no sistema.'
                : 'Encontramos mais de um convite. Escolha o CT correto para continuar.'}
            </p>
            {candidates.map((candidate) => (
              <button
                className="onboarding-option"
                key={candidate.invite_token}
                onClick={() => {
                  if (existingProfile) {
                    setSelectedCandidate(candidate)
                    setScreen('confirm-transfer')
                  } else {
                    void processClaim(candidate.invite_token)
                  }
                }}
                type="button"
              >
                <strong>{candidate.ct_nome}</strong>
                <span>{candidate.invite_role} · {candidate.invite_nome}</span>
              </button>
            ))}
          </div>
        )}

        {screen === 'confirm-transfer' && selectedCandidate && (
          <div className="onboarding-detail">
            <p>
              Confirmar vínculo com <strong>{selectedCandidate.ct_nome}</strong> como {selectedCandidate.invite_role}?
              {' O CT antigo não será excluído, mas sua conta deixará de estar vinculada a ele.'}
            </p>
            <button
              className="primary-button auth-submit"
              disabled={busy}
              onClick={() => void processClaim(selectedCandidate.invite_token)}
              type="button"
            >
              {busy ? 'Vinculando…' : 'Confirmar convite'}
            </button>
            <button className="text-button" onClick={() => setScreen('choose')} type="button">Escolher outro convite</button>
          </div>
        )}

        {screen === 'error' && error && (
          <p className="form-error" role="alert">{error}</p>
        )}
        {screen === 'error' && !existingProfile && (
          <button className="primary-button auth-submit" disabled={busy} onClick={() => void processClaim()} type="button">
            Tentar novamente
          </button>
        )}
        {error && screen !== 'error' && <p className="form-error" role="alert">{error}</p>}
        {onDismiss && (
          <button className="text-button" onClick={onDismiss} type="button">Continuar no CT atual</button>
        )}
      </section>
    </main>
  )
}

function ExistingInviteClaimGate() {
  const { profile, session } = useAuth()
  const [candidates, setCandidates] = useState<InviteCandidate[] | null>(null)
  const checkedUser = useRef<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [lookupError, setLookupError] = useState<string | null>(null)

  useEffect(() => {
    const userId = session?.user.id
    if (!userId || !profile || checkedUser.current === userId) return
    let active = true
    setLookupError(null)
    void supabase.rpc('claim_my_invite', { p_invite_token: null }).then(({ data, error }) => {
      if (!active) return
      checkedUser.current = userId
      if (error) {
        setLookupError(getErrorMessage(error, 'Não foi possível verificar convites para esta conta.'))
        return
      }
      if (data[0]?.outcome === 'confirm_transfer' || data[0]?.outcome === 'choose') {
        const pending = data.filter((candidate) => candidate.invite_token && candidate.ct_id)
        if (pending.length > 0) setCandidates(pending)
      } else if (data[0]?.outcome === 'profile_exists_with_invite') {
        setLookupError(
          `Há um convite pendente, mas o CT atual (${data[0].ct_nome}) possui dados ou não atende aos critérios seguros de transferência.`,
        )
      }
    }, (error: unknown) => {
      if (active) {
        checkedUser.current = userId
        setLookupError(getErrorMessage(error, 'Não foi possível verificar convites para esta conta.'))
      }
    })
    return () => { active = false }
  }, [attempt, profile, session?.user.id])

  if (profile && candidates) {
    return (
      <AccountOnboarding
        existingProfile={profile}
        initialCandidates={candidates}
        onDismiss={() => setCandidates(null)}
      />
    )
  }
  return (
    <>
      {lookupError && (
        <div className="onboarding-invite-alert" role="alert">
          <span>Não foi possível verificar convites: {lookupError}</span>
          <button
            onClick={() => {
              checkedUser.current = null
              setAttempt((value) => value + 1)
            }}
            type="button"
          >
            Tentar novamente
          </button>
        </div>
      )}
      <Outlet />
    </>
  )
}

function InactiveProfilePage() {
  const { signOut } = useAuth()
  const [error, setError] = useState<string | null>(null)

  async function handleSignOut() {
    try {
      await signOut()
    } catch (signOutError) {
      setError(getErrorMessage(signOutError, 'Não foi possível encerrar a sessão.'))
    }
  }

  return (
    <main className="subscription-gate">
      <section className="subscription-gate-card" role="alert">
        <p className="subscription-gate-kicker">APP.COMBATE</p>
        <h1>Acesso desativado</h1>
        <p>O dono do CT desativou seu acesso. Você não pode consultar nem alterar dados do CT. Fale com o dono para solicitar a reativação.</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary-button" onClick={() => void handleSignOut()} type="button">
          Sair da conta
        </button>
      </section>
    </main>
  )
}

function RequireSession() {
  const { session, profile, loading } = useAuth()
  const location = useLocation()

  if (loading) return <SplashScreen />
  if (!session) {
    return <Navigate replace state={{ from: location.pathname }} to="/login" />
  }
  if (!profile) return <AccountOnboarding />
  if (!profile.ativo) return <InactiveProfilePage />
  return <ExistingInviteClaimGate />
}

function RequireAuthenticatedSession() {
  const { session, loading } = useAuth()
  if (loading) return <SplashScreen />
  if (!session) return <Navigate replace to="/login" />
  return <Outlet />
}

function RequirePlatformAdmin() {
  const { profile, session, loading: authLoading } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [check, setCheck] = useState<
    { status: 'checking' }
    | { status: 'allowed' }
    | { status: 'denied' }
    | { status: 'error'; message: string }
  >({ status: 'checking' })

  useEffect(() => {
    if (authLoading || !session || profile?.ativo === false) return
    let active = true
    setCheck({ status: 'checking' })
    void supabase.rpc('is_platform_admin').then(({ data, error }) => {
      if (!active) return
      if (error) setCheck({ status: 'error', message: getErrorMessage(error, 'Não foi possível verificar a autorização.') })
      else setCheck({ status: data ? 'allowed' : 'denied' })
    }, (error: unknown) => {
      if (active) {
        setCheck({
          status: 'error',
          message: getErrorMessage(error, 'Não foi possível verificar a autorização.'),
        })
      }
    })
    return () => { active = false }
  }, [attempt, authLoading, profile?.ativo, session?.user.id])

  if (authLoading) return <SplashScreen />
  if (!session) return <Navigate replace to="/login" />
  if (profile?.ativo === false) return <InactiveProfilePage />
  if (check.status === 'checking') return <SplashScreen />
  if (check.status === 'denied') {
    return <Navigate replace to={profile ? '/admin' : '/login'} />
  }
  if (check.status === 'error') {
    return (
      <main className="subscription-gate">
        <section className="subscription-gate-card" role="alert">
          <h1>Não foi possível verificar o acesso</h1>
          <p>{check.message}</p>
          <button className="primary-button" onClick={() => setAttempt((value) => value + 1)} type="button">
            Tentar novamente
          </button>
        </section>
      </main>
    )
  }
  return <Outlet />
}

function PlatformHomeRedirect() {
  const { profile, session, loading: authLoading } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [check, setCheck] = useState<
    { status: 'checking' }
    | { status: 'resolved'; isPlatformAdmin: boolean }
    | { status: 'error'; message: string }
  >({ status: 'checking' })

  useEffect(() => {
    if (authLoading || !session || profile?.ativo === false) return
    let active = true
    setCheck({ status: 'checking' })
    void supabase.rpc('is_platform_admin').then(({ data, error }) => {
      if (!active) return
      if (error) setCheck({ status: 'error', message: getErrorMessage(error, 'Não foi possível verificar a autorização.') })
      else setCheck({ status: 'resolved', isPlatformAdmin: data })
    }, (error: unknown) => {
      if (active) {
        setCheck({
          status: 'error',
          message: getErrorMessage(error, 'Não foi possível verificar a autorização.'),
        })
      }
    })
    return () => { active = false }
  }, [attempt, authLoading, profile?.ativo, session?.user.id])

  if (authLoading) return <SplashScreen />
  if (!session) return <Navigate replace to="/login" />
  if (profile?.ativo === false) return <InactiveProfilePage />
  if (check.status === 'checking') return <SplashScreen />
  if (check.status === 'error') {
    return (
      <main className="subscription-gate">
        <section className="subscription-gate-card" role="alert">
          <h1>Não foi possível verificar o acesso</h1>
          <p>{check.message}</p>
          <button className="primary-button" onClick={() => setAttempt((value) => value + 1)} type="button">
            Tentar novamente
          </button>
        </section>
      </main>
    )
  }
  if (check.isPlatformAdmin) return <Navigate replace to="/super-admin" />
  if (!profile) return <AccountOnboarding />
  return <Navigate replace to={getRoleHome(profile.role)} />
}

function SuspendedAccessPage() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  async function handleSignOut() {
    setError(null)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (signOutError) {
      setError(getErrorMessage(signOutError, 'Não foi possível sair da conta.'))
    }
  }

  return (
    <main className="subscription-gate">
      <section className="subscription-gate-card" role="alert">
        <p className="subscription-gate-kicker">APP.COMBATE</p>
        <h1>Acesso temporariamente suspenso</h1>
        <p>Acesso temporariamente suspenso — assinatura pendente. Entre em contato com o suporte para regularizar.</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary-button" onClick={() => void handleSignOut()} type="button">
          Sair da conta
        </button>
      </section>
    </main>
  )
}

function ExpiredSubscriptionPage() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)

  async function handleSignOut() {
    setError(null)
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (signOutError) {
      setError(getErrorMessage(signOutError, 'Não foi possível sair da conta.'))
    }
  }

  return (
    <main className="subscription-expired-page">
      <section className="subscription-expired-card" role="alert">
        <p className="subscription-gate-kicker">APP.COMBATE</p>
        <h1>Validade do CT encerrada</h1>
        <p>A data de validade do CT terminou. O acesso às áreas do CT está bloqueado. Peça ao administrador da plataforma para renovar a validade.</p>
        {error && <p role="alert">{error}</p>}
        <button className="primary-button" onClick={() => void handleSignOut()} type="button">
          Sair da conta
        </button>
      </section>
    </main>
  )
}

function RequireActiveSubscription() {
  const { profile } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [check, setCheck] = useState<
    { status: 'checking' }
    | { status: 'ready'; subscriptionStatus: 'trial' | 'ativo' | 'suspenso' | 'vencido' }
    | { status: 'error'; message: string }
  >({ status: 'checking' })

  useEffect(() => {
    if (!profile?.ct_id) return
    let active = true
    setCheck({ status: 'checking' })
    void supabase.rpc('get_my_subscription_status').then(({ data, error }) => {
      if (!active) return
      if (error) {
        setCheck({ status: 'error', message: getErrorMessage(error, 'Não foi possível verificar a assinatura do CT.') })
      } else if (data === 'trial' || data === 'ativo' || data === 'suspenso' || data === 'vencido') {
        setCheck({ status: 'ready', subscriptionStatus: data })
      } else {
        setCheck({ status: 'error', message: 'O CT não retornou um status de assinatura válido.' })
      }
    }, (error: unknown) => {
      if (active) {
        setCheck({
          status: 'error',
          message: getErrorMessage(error, 'Não foi possível verificar a assinatura do CT.'),
        })
      }
    })
    return () => { active = false }
  }, [attempt, profile?.ct_id])

  if (!profile) return <AccountOnboarding />
  if (check.status === 'checking') return <SplashScreen />
  if (check.status === 'error') {
    return (
      <main className="subscription-gate">
        <section className="subscription-gate-card" role="alert">
          <h1>Não foi possível verificar a assinatura</h1>
          <p>{check.message}</p>
          <button className="primary-button" onClick={() => setAttempt((value) => value + 1)} type="button">
            Tentar novamente
          </button>
        </section>
      </main>
    )
  }
  if (check.subscriptionStatus === 'suspenso') return <SuspendedAccessPage />
  if (check.subscriptionStatus === 'vencido') return <ExpiredSubscriptionPage />
  return <Outlet />
}

function RequireRoles({ allowed }: { allowed: Array<'dono' | 'professor' | 'aluno'> }) {
  const { profile } = useAuth()
  if (!profile) return <AccountOnboarding />
  if (!allowed.includes(profile.role)) {
    return <Navigate replace to={getRoleHome(profile.role)} />
  }
  return <Outlet />
}

function StartRedirect() {
  const { session, loading } = useAuth()
  const location = useLocation()
  const callbackParams = new URLSearchParams(location.hash.slice(1))
  const callbackType = callbackParams.get('type')
  if (
    callbackParams.get('error_code') === 'otp_expired'
    || callbackType === 'invite'
    || callbackType === 'recovery'
  ) {
    return (
      <Navigate
        replace
        to={{ hash: location.hash, pathname: '/convite/aceitar' }}
      />
    )
  }
  if (loading) return <SplashScreen />
  if (!session) return <Navigate replace to="/login" />
  return <PlatformHomeRedirect />
}

function PublicOnly() {
  const { session, loading } = useAuth()
  if (loading) return <SplashScreen />
  if (session) return <PlatformHomeRedirect />
  return <Outlet />
}

function AppRoutes() {
  const location = useLocation()
  if (getTotemKioskOwnerId() && location.pathname !== TOTEM_KIOSK_PATH) {
    return (
      <Navigate
        replace
        to={{ hash: location.hash, pathname: TOTEM_KIOSK_PATH, search: location.search }}
      />
    )
  }

  return (
    <Routes>
      <Route element={<StartRedirect />} path="/" />
      <Route element={<PublicOnly />}>
        <Route element={<PageSuspense><LoginPage /></PageSuspense>} path="/login" />
        <Route element={<PageSuspense><SignupPage /></PageSuspense>} path="/cadastro" />
      </Route>
      {['/privacidade', '/termos', '/cookies', '/reembolso'].map((path) => (
        <Route
          element={<PageSuspense><LegalPage /></PageSuspense>}
          key={path}
          path={path}
        />
      ))}
      <Route element={<PageSuspense><AcceptInvitePage /></PageSuspense>} path="/convite/aceitar" />
      <Route element={<RequireAuthenticatedSession />}>
        <Route element={<RequirePlatformAdmin />}>
          <Route element={<PageSuspense><SuperAdminPage /></PageSuspense>} path="/super-admin" />
        </Route>
      </Route>
      <Route element={<RequireSession />}>
        <Route element={<RequireActiveSubscription />}>
          <Route element={<RequireRoles allowed={['dono', 'professor']} />}>
            <Route element={<PageSuspense><AdminShell /></PageSuspense>}>
              <Route element={<Outlet />} path="/admin">
                <Route element={<Navigate replace to="/admin/dashboard" />} index />
                <Route element={<PageSuspense><AdminDashboardPage /></PageSuspense>} path="dashboard" />
                <Route element={<RequireRoles allowed={['dono']} />}>
                  <Route element={<PageSuspense><AdminFinancePage /></PageSuspense>} path="financeiro" />
                </Route>
                <Route element={<PageSuspense><AdminStudentsPage /></PageSuspense>} path="alunos" />
                <Route element={<PageSuspense><AdminStudentRecordPage /></PageSuspense>} path="alunos/:id" />
                <Route element={<PageSuspense><InviteStudentPage /></PageSuspense>} path="alunos/convidar" />
                <Route element={<PageSuspense><AdminClassesPage /></PageSuspense>} path="turmas" />
                <Route element={<PageSuspense><AdminGraduationPage /></PageSuspense>} path="graduacao" />
                <Route element={<PageSuspense><AdminAnnouncementsPage /></PageSuspense>} path="novidades" />
                <Route element={<PageSuspense><AdminSettingsPage /></PageSuspense>} path="configuracoes" />
              </Route>
              <Route element={<PageSuspense><AdminTotemPage /></PageSuspense>} path="/totem" />
            </Route>
          </Route>
          <Route element={<RequireRoles allowed={['aluno']} />}>
            <Route element={<PageSuspense><StudentShell /></PageSuspense>}>
              <Route element={<Outlet />} path="/aluno">
                <Route element={<PageSuspense><StudentHome /></PageSuspense>} index />
                <Route element={<PageSuspense><StudentAgenda /></PageSuspense>} path="agenda" />
                <Route element={<PageSuspense><StudentAnnouncements /></PageSuspense>} path="novidades" />
                <Route element={<PageSuspense><StudentProfile /></PageSuspense>} path="perfil" />
              </Route>
              <Route element={<PageSuspense><RoundTimerPage /></PageSuspense>} path="/cronometro" />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route element={<PageSuspense><TotemKioskGate /></PageSuspense>}>
        <Route element={<RequireActiveSubscription />}>
          <Route element={<PageSuspense><AdminTotemPage kioskMode /></PageSuspense>} path={TOTEM_KIOSK_PATH} />
        </Route>
      </Route>
      <Route element={<StartRedirect />} path="*" />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <CookieConsentProvider>
          <AppRoutes />
          <CookieBanner />
        </CookieConsentProvider>
      </BrowserRouter>
    </AuthProvider>
  )
}
