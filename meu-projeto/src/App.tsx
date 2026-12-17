import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, getRoleHome, useAuth } from './auth/AuthProvider'
import { SplashScreen } from './components/Brand'
import { CookieBanner, CookieConsentProvider } from './components/CookieConsent'
import { supabase } from './lib/supabase'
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
const RoundTimerPage = lazy(() => import('./student/RoundTimer').then((module) => ({ default: module.RoundTimerPage })))
const StudentAgenda = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentAgenda })))
const StudentAnnouncements = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentAnnouncements })))
const StudentHome = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentHome })))
const StudentProfile = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentProfile })))
const StudentShell = lazy(() => import('./student/StudentPages').then((module) => ({ default: module.StudentShell })))

function PageSuspense({ children }: { children: ReactNode }) {
  return <Suspense fallback={<SplashScreen />}>{children}</Suspense>
}

function ProfileRequired() {
  const { error, refreshProfile, session, signOut } = useAuth()
  const navigate = useNavigate()

  async function retry() {
    try {
      const profile = await refreshProfile(session?.user.id)
      if (profile) navigate(getRoleHome(profile.role), { replace: true })
    } catch {
      // The error is already exposed in the auth context.
    }
  }

  return (
    <main className="auth-page flex min-h-screen items-center justify-center px-5">
      <section className="load-error-card" role="alert">
        <h1>Não foi possível carregar seu perfil</h1>
        <p>{error ?? 'Sua conta ainda não está vinculada a um perfil do app.'}</p>
        <div className="load-error-actions">
          <button className="primary-button" onClick={() => void retry()} type="button">
            Tentar novamente
          </button>
          <button
            className="text-button"
            onClick={async () => {
              await signOut()
              navigate('/login', { replace: true })
            }}
            type="button"
          >
            Voltar ao login
          </button>
        </div>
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
  if (!profile) return <ProfileRequired />
  return <Outlet />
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
    if (authLoading || !session) return
    let active = true
    setCheck({ status: 'checking' })
    void supabase.rpc('is_platform_admin').then(({ data, error }) => {
      if (!active) return
      if (error) setCheck({ status: 'error', message: error.message })
      else setCheck({ status: data ? 'allowed' : 'denied' })
    }).catch((error: unknown) => {
      if (active) {
        setCheck({
          status: 'error',
          message: error instanceof Error ? error.message : 'Não foi possível verificar a autorização.',
        })
      }
    })
    return () => { active = false }
  }, [attempt, authLoading, session?.user.id])

  if (authLoading || check.status === 'checking') return <SplashScreen />
  if (!session) return <Navigate replace to="/login" />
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
    if (authLoading || !session) return
    let active = true
    setCheck({ status: 'checking' })
    void supabase.rpc('is_platform_admin').then(({ data, error }) => {
      if (!active) return
      if (error) setCheck({ status: 'error', message: error.message })
      else setCheck({ status: 'resolved', isPlatformAdmin: data })
    }).catch((error: unknown) => {
      if (active) {
        setCheck({
          status: 'error',
          message: error instanceof Error ? error.message : 'Não foi possível verificar a autorização.',
        })
      }
    })
    return () => { active = false }
  }, [attempt, authLoading, session?.user.id])

  if (authLoading || check.status === 'checking') return <SplashScreen />
  if (!session) return <Navigate replace to="/login" />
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
  if (!profile) return <ProfileRequired />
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
      setError(signOutError instanceof Error ? signOutError.message : 'Não foi possível sair da conta.')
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

function RequireActiveSubscription() {
  const { profile } = useAuth()
  const [attempt, setAttempt] = useState(0)
  const [check, setCheck] = useState<
    { status: 'checking' }
    | { status: 'ready'; subscriptionStatus: 'trial' | 'ativo' | 'suspenso' }
    | { status: 'error'; message: string }
  >({ status: 'checking' })

  useEffect(() => {
    if (!profile?.ct_id) return
    let active = true
    setCheck({ status: 'checking' })
    void supabase.rpc('get_my_subscription_status').then(({ data, error }) => {
      if (!active) return
      if (error) {
        setCheck({ status: 'error', message: error.message })
      } else if (data === 'trial' || data === 'ativo' || data === 'suspenso') {
        setCheck({ status: 'ready', subscriptionStatus: data })
      } else {
        setCheck({ status: 'error', message: 'O CT não retornou um status de assinatura válido.' })
      }
    }).catch((error: unknown) => {
      if (active) {
        setCheck({
          status: 'error',
          message: error instanceof Error ? error.message : 'Não foi possível verificar a assinatura do CT.',
        })
      }
    })
    return () => { active = false }
  }, [attempt, profile?.ct_id])

  if (!profile) return <ProfileRequired />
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
  return <Outlet />
}

function RequireRoles({ allowed }: { allowed: Array<'dono' | 'professor' | 'aluno'> }) {
  const { profile } = useAuth()
  if (!profile) return <ProfileRequired />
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
                <Route element={<PageSuspense><AdminFinancePage /></PageSuspense>} path="financeiro" />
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
