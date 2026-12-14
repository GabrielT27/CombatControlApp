import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthProvider, getRoleHome, useAuth } from './auth/AuthProvider'
import { SplashScreen } from './components/Brand'
import { LoginPage, SignupPage } from './pages/AuthPages'
import { RoundTimerPage } from './student/RoundTimer'
import {
  StudentAgenda,
  StudentAnnouncements,
  StudentHome,
  StudentProfile,
  StudentShell,
} from './student/StudentPages'
import './App.css'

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

function StaffDashboard() {
  const { profile, signOut } = useAuth()
  return (
    <main className="staff-placeholder">
      <div className="staff-placeholder-card">
        <p className="eyebrow">Área de gestão</p>
        <h1>Olá, {profile?.nome}.</h1>
        <p>Seu perfil de {profile?.role} está autenticado. O painel administrativo será exibido aqui.</p>
        <button
          className="primary-button"
          onClick={() => void signOut()}
          type="button"
        >
          Sair da conta
        </button>
      </div>
    </main>
  )
}

function AppRoutes() {
  return (
    <Routes>
      <Route element={<StartRedirect />} path="/" />
      <Route element={<PublicOnly />}>
        <Route element={<LoginPage />} path="/login" />
        <Route element={<SignupPage />} path="/cadastro" />
      </Route>
      <Route element={<RequireSession />}>
        <Route element={<RequireRoles allowed={['aluno']} />}>
          <Route element={<StudentShell />}>
            <Route element={<Outlet />} path="/aluno">
              <Route element={<StudentHome />} index />
              <Route element={<StudentAgenda />} path="agenda" />
              <Route element={<StudentAnnouncements />} path="novidades" />
              <Route element={<StudentProfile />} path="perfil" />
            </Route>
            <Route element={<RoundTimerPage />} path="/cronometro" />
          </Route>
        </Route>
        <Route element={<RequireRoles allowed={['dono', 'professor']} />}>
          <Route element={<StaffDashboard />} path="/admin/dashboard" />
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
