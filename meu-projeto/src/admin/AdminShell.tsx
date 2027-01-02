import { useState } from 'react'
import {
  BarChart3,
  BellRing,
  CalendarDays,
  ClipboardList,
  CreditCard,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  Shield,
  X,
} from 'lucide-react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { Brand } from '../components/Brand'
import { getErrorMessage } from '../lib/errors'
import './AdminShell.css'

const navigation = [
  { to: '/admin/dashboard', label: 'Visão Geral', Icon: LayoutDashboard },
  { to: '/admin/financeiro', label: 'Financeiro', Icon: CreditCard },
  { to: '/admin/alunos', label: 'Alunos & Prontuário', Icon: ClipboardList },
  { to: '/admin/turmas', label: 'Turmas & Grade', Icon: CalendarDays },
  { to: '/admin/graduacao', label: 'Graduações & Exames', Icon: GraduationCap },
  { to: '/admin/novidades', label: 'Novidades & Comunicados', Icon: BellRing },
  { to: '/totem', label: 'Totem Facial', Icon: Shield },
  { to: '/admin/configuracoes', label: 'Configurações', Icon: Settings },
]

export function AdminShell() {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function handleSignOut() {
    setSignOutError(null)
    try {
      await signOut()
    } catch (error) {
      setSignOutError(getErrorMessage(error, 'Não foi possível sair da conta.'))
    }
  }

  return (
    <div className="admin-shell">
      {sidebarOpen && (
        <button
          aria-label="Fechar menu"
          className="admin-sidebar-scrim"
          onClick={() => setSidebarOpen(false)}
          type="button"
        />
      )}
      <aside className={`admin-sidebar${sidebarOpen ? ' is-open' : ''}`}>
        <div className="admin-brand">
          <Brand />
          <span className="admin-brand-product">app.combate</span>
        </div>
        <div className="admin-ct-label">
          <span className="admin-ct-indicator" />
          <span>GESTÃO DO CT</span>
        </div>
        <nav aria-label="Navegação administrativa" className="admin-navigation">
          {navigation
            .filter(({ to }) => profile?.role === 'dono' || to !== '/admin/financeiro')
            .map(({ to, label, Icon }) => (
              <NavLink
                aria-current={location.pathname === to ? 'page' : undefined}
                className={({ isActive }) => `admin-nav-link${isActive ? ' is-active' : ''}`}
                key={to}
                onClick={() => setSidebarOpen(false)}
                to={to}
              >
                <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
                <span>{label}</span>
              </NavLink>
            ))}
        </nav>
        <div className="admin-sidebar-footer">
          <div className="admin-user-avatar">{(profile?.nome ?? 'CT').slice(0, 1).toUpperCase()}</div>
          <div className="admin-user-copy">
            <strong>{profile?.nome ?? 'Equipe do CT'}</strong>
            <span>{profile?.role === 'dono' ? 'Gestor(a)' : 'Professor(a)'}</span>
          </div>
          <button
            aria-label="Sair da conta"
            className="admin-signout-button"
            onClick={() => void handleSignOut()}
            title="Sair da conta"
            type="button"
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <div className="admin-workspace">
        <header className="admin-topbar">
          <button
            aria-label={sidebarOpen ? 'Fechar menu' : 'Abrir menu'}
            className="admin-mobile-menu"
            onClick={() => setSidebarOpen((open) => !open)}
            type="button"
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="admin-topbar-copy">
            <h1>Olá, {profile?.nome?.split(/\s+/)[0] ?? 'Mestre(a)'}!</h1>
            <p>Bem-vindo(a) ao painel do seu CT.</p>
          </div>
          <div className="admin-topbar-actions">
            <span className="admin-live-dot" />
            <span>Painel do CT</span>
            <BarChart3 aria-hidden="true" size={18} />
          </div>
        </header>
        {signOutError && <p className="admin-shell-error" role="alert">{signOutError}</p>}
        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
