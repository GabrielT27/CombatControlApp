import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Apple, ArrowLeft, Eye, EyeOff } from 'lucide-react'
import { Brand } from '../components/Brand'
import { getRoleHome, useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível concluir a solicitação.'
}

function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <main className="auth-page flex min-h-screen items-center justify-center px-5 py-10">
      <section className="auth-panel">
        <Link className="auth-back" to="/" aria-label="Voltar">
          <ArrowLeft size={17} />
        </Link>
        <Brand compact />
        <p className="auth-tagline">Gestão e combate lado a lado</p>
        {children}
      </section>
    </main>
  )
}

function GoogleMark() {
  return (
    <span aria-hidden="true" className="google-mark">
      G
    </span>
  )
}

function SocialButtons() {
  const [socialError, setSocialError] = useState<string | null>(null)
  const [loadingProvider, setLoadingProvider] = useState<string | null>(null)

  async function signInWithProvider(provider: 'google' | 'apple') {
    setSocialError(null)
    setLoadingProvider(provider)
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: window.location.origin },
    })
    if (error) {
      setSocialError(error.message)
      setLoadingProvider(null)
    }
  }

  return (
    <>
      <div className="social-divider"><span>ou continue com</span></div>
      <div className="social-buttons">
        <button
          className="social-button"
          disabled={loadingProvider !== null}
          onClick={() => void signInWithProvider('google')}
          type="button"
        >
          <GoogleMark />
          {loadingProvider === 'google' ? 'Conectando…' : 'Continuar com Google'}
        </button>
        <button
          className="social-button"
          disabled={loadingProvider !== null}
          onClick={() => void signInWithProvider('apple')}
          type="button"
        >
          <Apple size={17} fill="currentColor" />
          {loadingProvider === 'apple' ? 'Conectando…' : 'Continuar com Apple'}
        </button>
      </div>
      {socialError && <p className="form-error" role="alert">{socialError}</p>}
    </>
  )
}

export function LoginPage() {
  const navigate = useNavigate()
  const { session, profile, refreshProfile } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (session && profile) return <Navigate to={getRoleHome(profile.role)} replace />

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)

    try {
      const { data, error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      })
      if (signInError) throw signInError
      if (!data.user) throw new Error('O Supabase não retornou um usuário autenticado.')

      const currentProfile = await refreshProfile(data.user.id)
      if (!currentProfile) throw new Error('Não foi possível carregar seu perfil.')
      navigate(getRoleHome(currentProfile.role), { replace: true })
    } catch (loginError) {
      setError(errorMessage(loginError))
    } finally {
      setBusy(false)
    }
  }

  async function handleForgotPassword() {
    setError(null)
    setNotice(null)
    if (!email.trim()) {
      setError('Informe seu e-mail para receber o link de recuperação.')
      return
    }

    setBusy(true)
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(
      email.trim(),
      { redirectTo: `${window.location.origin}/login` },
    )
    setBusy(false)

    if (resetError) setError(resetError.message)
    else setNotice('Se este e-mail estiver cadastrado, enviaremos um link de recuperação.')
  }

  return (
    <AuthFrame>
      <h1 className="auth-title">Entre para o seu CT</h1>
      <p className="auth-description">Acesse sua rotina de treino e evolução.</p>
      <form className="auth-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="field-label" htmlFor="login-email">Usuário / E-mail</label>
        <input
          autoComplete="username"
          className="auth-input"
          id="login-email"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="seu@email.com"
          required
          type="email"
          value={email}
        />

        <label className="field-label" htmlFor="login-password">Senha</label>
        <div className="password-field">
          <input
            autoComplete="current-password"
            className="auth-input"
            id="login-password"
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Sua senha"
            required
            type={showPassword ? 'text' : 'password'}
            value={password}
          />
          <button
            aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
            className="password-toggle"
            onClick={() => setShowPassword((visible) => !visible)}
            type="button"
          >
            {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
          </button>
        </div>

        <button
          className="forgot-link"
          disabled={busy}
          onClick={() => void handleForgotPassword()}
          type="button"
        >
          Esqueci minha senha
        </button>

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        <button className="primary-button auth-submit" disabled={busy} type="submit">
          {busy ? 'Aguarde…' : 'Entrar'}
        </button>
      </form>

      <SocialButtons />
      <p className="auth-switch">
        Ainda não tem conta? <Link to="/cadastro">Criar conta</Link>
      </p>
    </AuthFrame>
  )
}

export function SignupPage() {
  const navigate = useNavigate()
  const { session, profile } = useAuth()
  const [name, setName] = useState('')
  const [ctName, setCtName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (session && profile) return <Navigate to={getRoleHome(profile.role)} replace />

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)

    const { data, error: signupError } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        data: { nome: name.trim(), ct_name: ctName.trim() },
        emailRedirectTo: window.location.origin,
      },
    })

    setBusy(false)
    if (signupError) {
      setError(signupError.message)
      return
    }

    if (!data.session) {
      setNotice('Conta criada. Verifique seu e-mail para confirmar o cadastro.')
      return
    }

    try {
      const { data: profileData, error: profileError } = await supabase
        .from('perfis')
        .select('id, ct_id, nome, role, created_at')
        .eq('id', data.user.id)
        .maybeSingle()
      if (profileError) throw profileError
      if (!profileData) {
        throw new Error('Cadastro feito, mas o perfil não apareceu. Verifique a migration do Supabase.')
      }
      navigate(getRoleHome(profileData.role), { replace: true })
    } catch (profileLoadError) {
      setError(errorMessage(profileLoadError))
    }
  }

  return (
    <AuthFrame>
      <h1 className="auth-title">Comece sua jornada</h1>
      <p className="auth-description">Crie o acesso do responsável pelo seu CT.</p>
      <form className="auth-form signup-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="field-label" htmlFor="signup-name">Nome completo</label>
        <input
          autoComplete="name"
          className="auth-input"
          id="signup-name"
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />

        <label className="field-label" htmlFor="signup-ct">Nome do CT</label>
        <input
          autoComplete="organization"
          className="auth-input"
          id="signup-ct"
          onChange={(event) => setCtName(event.target.value)}
          required
          value={ctName}
        />

        <label className="field-label" htmlFor="signup-email">E-mail</label>
        <input
          autoComplete="email"
          className="auth-input"
          id="signup-email"
          onChange={(event) => setEmail(event.target.value)}
          required
          type="email"
          value={email}
        />

        <label className="field-label" htmlFor="signup-password">Senha</label>
        <input
          autoComplete="new-password"
          className="auth-input"
          id="signup-password"
          minLength={8}
          onChange={(event) => setPassword(event.target.value)}
          required
          type="password"
          value={password}
        />

        {error && <p className="form-error" role="alert">{error}</p>}
        {notice && <p className="form-success" role="status">{notice}</p>}
        <button className="primary-button auth-submit" disabled={busy} type="submit">
          {busy ? 'Criando conta…' : 'Criar conta'}
        </button>
      </form>
      <p className="auth-switch">
        Já tem acesso? <Link to="/login">Entrar</Link>
      </p>
    </AuthFrame>
  )
}
