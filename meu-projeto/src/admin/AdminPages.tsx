import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, Copy, LogOut, MessageCircle, UserPlus } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'

type AdminStudent = Pick<
  Database['public']['Tables']['alunos']['Row'],
  'id' | 'nome' | 'modalidade' | 'status' | 'ativado_em' | 'created_at'
>
type CTPlan = Pick<
  Database['public']['Tables']['cts']['Row'],
  'plano' | 'preco_mensal' | 'limite_alunos' | 'modalidades_ativas'
>

function messageFromError(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível concluir a operação.'
}

export function StaffDashboard() {
  const { profile, signOut } = useAuth()
  const [signOutError, setSignOutError] = useState<string | null>(null)

  async function handleSignOut() {
    try {
      await signOut()
    } catch (error) {
      setSignOutError(messageFromError(error))
    }
  }

  return (
    <main className="admin-page staff-dashboard">
      <header className="admin-page-header staff-dashboard-header">
        <div>
          <p className="eyebrow">Área de gestão</p>
          <h1>Olá, {profile?.nome}.</h1>
        </div>
        <button
          aria-label="Sair da conta"
          className="icon-button"
          onClick={() => void handleSignOut()}
          type="button"
        >
          <LogOut size={17} />
        </button>
      </header>
      <section className="admin-card staff-welcome-card">
        <p>Seu perfil de {profile?.role} está autenticado. Gerencie os alunos e acompanhe os convites do CT.</p>
        <div className="staff-placeholder-actions">
          <Link className="primary-button" to="/admin/alunos/convidar">
            <UserPlus size={16} />
            Convidar aluno
          </Link>
        </div>
        {signOutError && <p className="form-error" role="alert">{signOutError}</p>}
      </section>
      <StudentRoster />
    </main>
  )
}

function StudentRoster() {
  const { profile } = useAuth()
  const [students, setStudents] = useState<AdminStudent[]>([])
  const [plan, setPlan] = useState<CTPlan | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true

    async function loadRoster() {
      if (!profile?.ct_id) {
        setLoading(false)
        return
      }

      setLoading(true)
      setError(null)
      try {
        const [planResult, studentsResult] = await Promise.all([
          supabase
            .from('cts')
            .select('plano, preco_mensal, limite_alunos, modalidades_ativas')
            .eq('id', profile.ct_id)
            .single(),
          supabase
            .from('alunos')
            .select('id, nome, modalidade, status, ativado_em, created_at')
            .eq('ct_id', profile.ct_id)
            .order('created_at', { ascending: false }),
        ])

        if (planResult.error) throw planResult.error
        if (studentsResult.error) throw studentsResult.error
        if (active) {
          setPlan(planResult.data)
          setStudents(studentsResult.data)
        }
      } catch (loadError) {
        if (active) setError(messageFromError(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadRoster()
    return () => {
      active = false
    }
  }, [profile?.ct_id, refreshKey])

  const activeCount = students.filter((student) => student.status === 'ativo').length
  const limitLabel = plan?.limite_alunos === null
    ? 'Ilimitado'
    : String(plan?.limite_alunos ?? '—')

  return (
    <section aria-labelledby="student-roster-title" className="admin-card student-roster">
      <header className="student-roster-header">
        <div>
          <p className="eyebrow">Equipe do CT</p>
          <h2 id="student-roster-title">Alunos cadastrados</h2>
        </div>
        {plan && !error && (
          <span className="roster-plan">
            {plan.plano.toUpperCase()} · {activeCount}/{limitLabel}
          </span>
        )}
      </header>
      {plan && !error && (
        <p className="roster-limit-note">
          Vagas ocupadas por alunos ativos e convites pendentes ·{' '}
          {new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(plan.preco_mensal)}/mês
        </p>
      )}
      {error && (
        <div className="roster-error" role="alert">
          <p>{error}</p>
          <button className="text-button" onClick={() => setRefreshKey((key) => key + 1)} type="button">
            Tentar novamente
          </button>
        </div>
      )}
      {loading ? (
        <p className="roster-empty" role="status">Carregando alunos…</p>
      ) : error ? null : students.length > 0 ? (
        <ul className="roster-list">
          {students.map((student) => {
            const statusLabel = !student.ativado_em
              ? 'Pendente'
              : student.status === 'ativo'
                ? 'Ativo'
                : student.status === 'trancado'
                  ? 'Trancado'
                  : 'Inativo'
            return (
              <li className="roster-item" key={student.id}>
                <div className="roster-student-copy">
                  <strong>{student.nome}</strong>
                  <span>{student.modalidade} · cadastrado em {new Date(student.created_at).toLocaleDateString('pt-BR')}</span>
                </div>
                <span className={`student-status-badge status-${student.ativado_em ? student.status : 'pendente'}`}>
                  {statusLabel}
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="roster-empty">Nenhum aluno cadastrado. Envie o primeiro convite para começar.</p>
      )}
    </section>
  )
}

export function InviteStudentPage() {
  const { profile } = useAuth()
  const [modalities, setModalities] = useState<string[]>([])
  const [plan, setPlan] = useState<CTPlan | null>(null)
  const [studentCount, setStudentCount] = useState(0)
  const [modality, setModality] = useState('')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [delivery, setDelivery] = useState<'email' | 'link'>('email')
  const [activationLink, setActivationLink] = useState<string | null>(null)
  const [inviteName, setInviteName] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [loadingModalities, setLoadingModalities] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let active = true

    async function loadModalities() {
      if (!profile?.ct_id) {
        setLoadingModalities(false)
        return
      }

      setLoadingModalities(true)
      try {
        const [ctResult, countResult] = await Promise.all([
          supabase
            .from('cts')
            .select('modalidades_ativas, plano, preco_mensal, limite_alunos')
            .eq('id', profile.ct_id)
            .single(),
          supabase
            .from('alunos')
            .select('id', { count: 'exact', head: true })
            .eq('ct_id', profile.ct_id)
            .eq('status', 'ativo'),
        ])

        if (ctResult.error) throw ctResult.error
        if (countResult.error) throw countResult.error
        if (active) {
          setPlan(ctResult.data)
          setStudentCount(countResult.count ?? 0)
          setModalities(ctResult.data.modalidades_ativas)
          setModality((current) => current || ctResult.data.modalidades_ativas[0] || '')
          setError(null)
        }
      } catch (loadError) {
        if (active) setError(messageFromError(loadError))
      } finally {
        if (active) setLoadingModalities(false)
      }
    }

    void loadModalities()
    return () => {
      active = false
    }
  }, [profile?.ct_id])

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    setActivationLink(null)
    setCopied(false)

    try {
      const { data, error: inviteError } = await supabase.functions.invoke<{
        email: string
        student_id: string
        delivery: 'email' | 'link'
        invitation_sent: boolean
        activation_link?: string
      }>('invite-student', {
        body: { name: name.trim(), email: email.trim(), modality, delivery },
      })

      if (inviteError) {
        const response = 'context' in inviteError ? inviteError.context : null
        if (response instanceof Response) {
          const responseBody = await response.json() as { error?: unknown }
          if (typeof responseBody.error === 'string') throw new Error(responseBody.error)
        }
        throw inviteError
      }
      if (!data?.student_id) throw new Error('O servidor não confirmou o convite.')
      if (data.delivery === 'link' && !data.activation_link) {
        throw new Error('O convite foi criado, mas o servidor não retornou o link de ativação.')
      }

      setNotice(data.delivery === 'email'
        ? `Convite enviado por e-mail para ${data.email}.`
        : `Link de ativação gerado para ${data.email}. Envie-o diretamente ao aluno.`)
      setActivationLink(data.activation_link ?? null)
      setInviteName(name.trim())
      setStudentCount((count) => count + 1)
      setName('')
      setEmail('')
    } catch (inviteError) {
      setError(messageFromError(inviteError))
    } finally {
      setBusy(false)
    }
  }

  async function copyActivationLink() {
    if (!activationLink) return
    setError(null)
    try {
      await navigator.clipboard.writeText(activationLink)
      setCopied(true)
    } catch (copyError) {
      setError(`Não foi possível copiar automaticamente: ${messageFromError(copyError)}. Selecione e copie o link exibido.`)
    }
  }

  const limitReached = Boolean(
    plan && plan.limite_alunos !== null && studentCount >= plan.limite_alunos,
  )
  const whatsappUrl = activationLink
    ? `https://wa.me/?text=${encodeURIComponent(`Olá${inviteName ? `, ${inviteName}` : ''}! Ative seu acesso ao app.combate por este link: ${activationLink}`)}`
    : null

  return (
    <main className="admin-page">
      <header className="admin-page-header">
        <Link aria-label="Voltar ao painel" className="icon-button" to="/admin">
          <ArrowLeft size={17} />
        </Link>
        <div>
          <p className="eyebrow">Equipe do CT</p>
          <h1>Convidar aluno</h1>
        </div>
      </header>

      <section className="admin-card">
        <p className="admin-card-description">
          Envie um convite por e-mail ou gere um link seguro para compartilhar diretamente pelo WhatsApp.
        </p>
        {plan && (
          <p className="roster-limit-note invite-limit-note">
            Plano {plan.plano.toUpperCase()} · {studentCount}/{plan.limite_alunos ?? 'Ilimitado'} vagas ocupadas
          </p>
        )}
        <form className="auth-form invite-form" onSubmit={(event) => void handleSubmit(event)}>
          <label className="field-label" htmlFor="invite-student-name">Nome do aluno</label>
          <input
            autoComplete="name"
            className="auth-input"
            id="invite-student-name"
            onChange={(event) => setName(event.target.value)}
            required
            value={name}
          />

          <label className="field-label" htmlFor="invite-student-email">E-mail do aluno</label>
          <input
            autoComplete="email"
            className="auth-input"
            id="invite-student-email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />

          <label className="field-label" htmlFor="invite-student-modality">Modalidade</label>
          <select
            className="auth-input invite-select"
            disabled={loadingModalities || modalities.length === 0}
            id="invite-student-modality"
            onChange={(event) => setModality(event.target.value)}
            required
            value={modality}
          >
            {modalities.length === 0 && <option value="">Nenhuma modalidade ativa</option>}
            {modalities.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>

          <label className="field-label" htmlFor="invite-delivery">Como enviar o convite</label>
          <select
            className="auth-input invite-select"
            id="invite-delivery"
            onChange={(event) => setDelivery(event.target.value === 'link' ? 'link' : 'email')}
            value={delivery}
          >
            <option value="email">Enviar por e-mail</option>
            <option value="link">Gerar link para WhatsApp</option>
          </select>

          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          {activationLink && (
            <div className="activation-link-panel">
              <label className="field-label" htmlFor="activation-link">Link de ativação</label>
              <textarea
                className="auth-input activation-link-input"
                id="activation-link"
                readOnly
                value={activationLink}
              />
              <div className="activation-link-actions">
                <button className="primary-button" onClick={() => void copyActivationLink()} type="button">
                  <Copy size={15} />
                  {copied ? 'Link copiado' : 'Copiar link'}
                </button>
                {whatsappUrl && (
                  <a className="whatsapp-button" href={whatsappUrl} rel="noreferrer" target="_blank">
                    <MessageCircle size={15} />
                    Enviar pelo WhatsApp
                  </a>
                )}
              </div>
            </div>
          )}
          <button
            className="primary-button auth-submit"
            disabled={busy || loadingModalities || modalities.length === 0 || !plan || limitReached}
            type="submit"
          >
            {busy
              ? delivery === 'email' ? 'Enviando convite…' : 'Gerando link…'
              : delivery === 'email' ? 'Enviar convite' : 'Gerar link de ativação'}
          </button>
          {limitReached && (
            <p className="form-error" role="alert">
              O limite de alunos do plano {plan?.plano.toUpperCase()} foi atingido.
            </p>
          )}
        </form>
      </section>
    </main>
  )
}
