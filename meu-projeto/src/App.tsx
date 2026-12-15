import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, getRoleHome, useAuth } from './auth/AuthProvider'
import { SplashScreen } from './components/Brand'
import './App.css'

const LoginPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.LoginPage })))
const SignupPage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.SignupPage })))
const AcceptInvitePage = lazy(() => import('./pages/AuthPages').then((module) => ({ default: module.AcceptInvitePage })))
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

function RequireRoles({ allowed }: { allowed: Array<'dono' | 'professor' | 'aluno'> }) {
  const { profile } = useAuth()
  if (!profile) return <ProfileRequired />
  if (!allowed.includes(profile.role)) {
    return <Navigate replace to={getRoleHome(profile.role)} />
  }
  return <Outlet />
}

function StartRedirect() {
  const { session, profile, loading } = useAuth()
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
  if (!profile) return <ProfileRequired />
  return <Navigate replace to={getRoleHome(profile.role)} />
}

function PublicOnly() {
  const { session, profile, loading } = useAuth()
  if (loading) return <SplashScreen />
  if (session && profile) return <Navigate replace to={getRoleHome(profile.role)} />
  if (session && !profile) return <ProfileRequired />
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
      <Route element={<PageSuspense><AcceptInvitePage /></PageSuspense>} path="/convite/aceitar" />
      <Route element={<RequireSession />}>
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
      <Route element={<StartRedirect />} path="*" />
    </Routes>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </AuthProvider>
  )
}
