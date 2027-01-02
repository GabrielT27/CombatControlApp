import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  ArrowRight,
  Bell,
  Building2,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Clock3,
  CreditCard,
  Flame,
  LogOut,
  Megaphone,
  Medal,
  Settings,
  Timer,
  Trophy,
  UserRound,
  X,
} from 'lucide-react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { CookiePreferencesButton } from '../components/CookieConsent'
import { CompanyDetails, LegalFooterLinks } from '../pages/LegalPages'
import { supabase } from '../lib/supabase'
import { RoundTimerProvider } from './RoundTimer'
import {
  dateKey,
  formatCurrency,
  formatDate,
  getMonday,
  getWeeklyStreak,
  parseDateOnly,
  StudentDataProvider,
  useStudentData,
} from './StudentData'
import type { Database, Json } from '../lib/database.types'

type Presenca = Database['public']['Tables']['presencas']['Row']
type Turma = Database['public']['Tables']['turmas']['Row']
type PageProps = { title: string; eyebrow?: string; children?: ReactNode }

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function errorDetails(error: unknown) {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>
    const parts = ['message', 'details', 'hint', 'code', 'statusCode']
      .map((key) => record[key])
      .filter((value): value is string | number => typeof value === 'string' || typeof value === 'number')
      .map(String)
      .filter((value, index, values) => value.length > 0 && values.indexOf(value) === index)
    if (parts.length > 0) return parts.join(' · ')
  }
  if (error instanceof Error) return error.message
  return 'Erro inesperado sem detalhes fornecidos pelo serviço.'
}

function PageHeader({ title, eyebrow, children }: PageProps) {
  return (
    <header className="student-page-header">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  )
}

function StudentBottomNav() {
  const { announcements } = useStudentData()
  const links = [
    { to: '/aluno', label: 'Início', Icon: CircleCheck, end: true },
    { to: '/aluno/agenda', label: 'Agenda', Icon: CalendarDays },
    { to: '/cronometro', label: 'Cronômetro', Icon: Timer },
    { to: '/aluno/novidades', label: 'Novidades', Icon: Megaphone },
    { to: '/aluno/perfil', label: 'Perfil', Icon: UserRound },
  ]

  return (
    <nav aria-label="Navegação do aluno" className="student-bottom-nav">
      {links.map(({ to, label, Icon, end }) => (
        <NavLink
          aria-label={label}
          className={({ isActive }) => `bottom-nav-link${isActive ? ' is-active' : ''}`}
          end={end}
          key={to}
          to={to}
        >
          <span className="bottom-nav-icon">
            <Icon size={19} strokeWidth={2} />
            {label === 'Novidades' && announcements.some((item) => item.fixado) && (
              <span className="nav-notification-dot" />
            )}
          </span>
          <span className="bottom-nav-label">{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

function StudentFrame() {
  const { profile, signOut } = useAuth()
  const location = useLocation()
  const { student, warnings, loading, error, reload } = useStudentData()

  if (loading) {
    return (
      <div className="student-app flex min-h-screen items-center justify-center">
        <div className="loading-state" role="status">Carregando seu espaço de treino…</div>
      </div>
    )
  }

  if (error || !student || !profile) {
    return (
      <div className="student-app flex min-h-screen items-center justify-center">
        <section className="load-error-card" role="alert">
          <div className="load-error-icon"><UserRound size={22} /></div>
          <h1>Não conseguimos abrir seu espaço</h1>
          <p>{error ?? 'Seu perfil de aluno não está disponível.'}</p>
          <div className="load-error-actions">
            <button className="primary-button" onClick={() => void reload()} type="button">
              Tentar novamente
            </button>
            <button className="text-button" onClick={() => void signOut()} type="button">
              Sair da conta
            </button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="student-app">
      <main className="student-main" key={location.pathname}>
        {warnings.length > 0 && (
          <div className="student-data-warning" role="alert">
            <strong>Algumas informações não puderam ser carregadas.</strong>
            <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          </div>
        )}
        <Outlet />
      </main>
      <StudentBottomNav />
    </div>
  )
}

export function StudentShell() {
  return (
    <StudentDataProvider>
      <RoundTimerProvider>
        <StudentFrame />
      </RoundTimerProvider>
    </StudentDataProvider>
  )
}

function StudentIdentity() {
  const { profile } = useAuth()
  const { student, updateStudentAvatar } = useStudentData()
  const [notice, setNotice] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [selectedAvatar, setSelectedAvatar] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [avatarError, setAvatarError] = useState<string | null>(null)
  const [avatarNotice, setAvatarNotice] = useState<string | null>(null)
  const [savingAvatar, setSavingAvatar] = useState(false)
  const fileInput = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  if (!student || !profile) return null

  function chooseAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    setAvatarError(null)
    setAvatarNotice(null)
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setAvatarError('Selecione uma imagem PNG, JPEG ou WebP.')
      event.currentTarget.value = ''
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      setAvatarError('A imagem deve ter no máximo 5 MB.')
      event.currentTarget.value = ''
      return
    }
    setSelectedAvatar(file)
    setPreviewUrl(URL.createObjectURL(file))
  }

  async function saveAvatar() {
    if (!profile) {
      setAvatarError('Não foi possível identificar a conta responsável pelo perfil.')
      return
    }
    if (!selectedAvatar) {
      setAvatarError('Escolha uma imagem antes de salvar.')
      return
    }
    setSavingAvatar(true)
    setAvatarError(null)
    setAvatarNotice(null)
    let saveStage = 'upload do bucket student-avatars'
    try {
      const extension = selectedAvatar.type === 'image/png' ? 'png'
        : selectedAvatar.type === 'image/webp' ? 'webp' : 'jpg'
      const objectPath = `${profile.id}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('student-avatars')
        .upload(objectPath, selectedAvatar, {
          cacheControl: '3600',
          contentType: selectedAvatar.type,
          upsert: true,
        })
      if (uploadError) throw uploadError
      const { data: { publicUrl } } = supabase.storage.from('student-avatars').getPublicUrl(objectPath)
      saveStage = 'atualização do registro do aluno'
      const { error: updateError } = await supabase.rpc('update_my_student_avatar', {
        p_avatar_url: publicUrl,
      })
      if (updateError) throw updateError
      updateStudentAvatar(publicUrl)
      setSelectedAvatar(null)
      setPreviewUrl(null)
      if (fileInput.current) fileInput.current.value = ''
      setAvatarNotice('Foto de perfil atualizada.')
    } catch (saveError) {
      const details = errorDetails(saveError)
      const normalizedError = details.toLocaleLowerCase('pt-BR')
      const remediation = normalizedError.includes('bucket not found')
        || normalizedError.includes('student-avatars')
        && normalizedError.includes('not found')
        ? ' Confirme que a migration 20261217190000_student_avatar_and_biometric_security.sql foi aplicada.'
        : normalizedError.includes('row-level security')
          || normalizedError.includes('permission denied')
          ? ' Verifique as permissões de SELECT, INSERT e UPDATE do bucket e a policy do Storage para a pasta do usuário.'
          : normalizedError.includes('pgrst202')
            || normalizedError.includes('function')
            && normalizedError.includes('not found')
            ? ' Aplique a migration 20261217190000_student_avatar_and_biometric_security.sql para criar a RPC de perfil.'
            : ''
      setAvatarError(`Falha na ${saveStage}: ${details}.${remediation}`)
    } finally {
      setSavingAvatar(false)
    }
  }

  return (
    <div className="student-identity">
      <div className="student-avatar">
        {student.avatar_url
          ? <img alt="" src={student.avatar_url} />
          : initials(student.nome || profile.nome || 'Atleta')}
      </div>
      <div className="student-identity-copy">
        <span className="identity-name">{student.nome}</span>
        <span>{student.modalidade} · {student.graduacao_atual}</span>
      </div>
      <button
        aria-label={notice ? 'Notificações já exibidas' : 'Notificações'}
        className={`icon-button${notice ? ' is-active' : ''}`}
        onClick={() => setNotice((value) => !value)}
        type="button"
      >
        <Bell size={17} />
      </button>
      <button
        aria-label="Alterar foto de perfil"
        className="icon-button"
        onClick={() => {
          setProfileOpen(true)
          setAvatarError(null)
          setAvatarNotice(null)
        }}
        title="Alterar foto de perfil"
        type="button"
      >
        <Settings size={17} />
      </button>
      {notice && (
        <span className="notice-hint" role="status">
          Você está em dia com os avisos do seu CT.
        </span>
      )}
      {profileOpen && (
        <div
          className="student-profile-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setProfileOpen(false)
          }}
        >
          <section aria-labelledby="student-photo-title" aria-modal="true" className="student-profile-dialog" role="dialog">
            <header>
              <div><p className="eyebrow">Sua conta</p><h2 id="student-photo-title">Foto de perfil</h2></div>
              <button aria-label="Fechar" className="icon-button" onClick={() => setProfileOpen(false)} type="button">
                <X size={17} />
              </button>
            </header>
            <div className="student-profile-preview">
              {previewUrl || student.avatar_url
                ? <img alt="Pré-visualização da foto de perfil" src={previewUrl ?? student.avatar_url ?? ''} />
                : <span>{initials(student.nome || profile.nome || 'Atleta')}</span>}
            </div>
            <p className="student-profile-name">{student.nome}</p>
            <label className="student-photo-picker">
              Selecionar imagem
              <input
                accept="image/png,image/jpeg,image/webp"
                onChange={chooseAvatar}
                ref={fileInput}
                type="file"
              />
            </label>
            <p className="student-photo-help">PNG, JPEG ou WebP · até 5 MB</p>
            {avatarError && <p className="student-profile-error" role="alert">{avatarError}</p>}
            {avatarNotice && <p className="student-profile-success" role="status">{avatarNotice}</p>}
            <footer>
              <button className="text-button" onClick={() => setProfileOpen(false)} type="button">Fechar</button>
              <button className="primary-button" disabled={!selectedAvatar || savingAvatar} onClick={() => void saveAvatar()} type="button">
                {savingAvatar ? 'Salvando…' : 'Salvar foto'}
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  )
}

function startOfWeek(date: Date) {
  return getMonday(date)
}

function countThisWeek(attendance: Presenca[], now = new Date()) {
  const start = startOfWeek(now)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  return attendance.filter((record) => {
    const date = parseDateOnly(record.data)
    return date >= start && date < end
  }).length
}

function nextGraduation(
  current: string,
  modality: string,
  rules: Json,
) {
  if (rules && typeof rules === 'object' && !Array.isArray(rules)) {
    const configuration = (rules as Record<string, Json>)[modality]
    const ranks = Array.isArray(configuration)
      ? configuration
      : configuration && typeof configuration === 'object' && !Array.isArray(configuration)
        ? (configuration as Record<string, Json>).faixas
        : null
    if (Array.isArray(ranks)) {
      const names = ranks.filter((rank): rank is string => typeof rank === 'string')
      const index = names.findIndex(
        (rank) => rank.toLocaleLowerCase('pt-BR') === current.toLocaleLowerCase('pt-BR'),
      )
      if (index >= 0 && names[index + 1]) return names[index + 1]
    }
  }

  if (modality.toLocaleLowerCase('pt-BR').includes('jiu')) {
    const adultRanks = ['Branca', 'Azul', 'Roxa', 'Marrom', 'Preta']
    const index = adultRanks.findIndex(
      (rank) => rank.toLocaleLowerCase('pt-BR') === current.toLocaleLowerCase('pt-BR'),
    )
    if (index >= 0 && adultRanks[index + 1]) return adultRanks[index + 1]
  }

  return 'Definida pelo CT'
}

function monthsBetween(dateValue: string | null) {
  if (!dateValue) return null
  const date = parseDateOnly(dateValue)
  const now = new Date()
  return Math.max(
    0,
    (now.getFullYear() - date.getFullYear()) * 12 + now.getMonth() - date.getMonth(),
  )
}

function lastActivity(attendance: Presenca[], workouts: ReturnType<typeof useStudentData>['workouts']) {
  const latestAttendance = attendance.reduce<{
    date: Date
    modality: string
    duration: number
    label: string
  } | null>((latest, item) => {
    const date = parseDateOnly(item.data)
    if (latest && latest.date >= date) return latest
    return {
      date,
      modality: 'Treino em turma',
      duration: item.duracao_minutos,
      label: 'Presença registrada',
    }
  }, null)

  const latestWorkout = workouts.reduce<{
    date: Date
    modality: string
    duration: number
    label: string
  } | null>((latest, item) => {
    const date = new Date(item.data_treino)
    if (latest && latest.date >= date) return latest
    return {
      date,
      modality: item.modalidade,
      duration: item.duracao_minutos,
      label: 'Treino concluído',
    }
  }, null)

  if (!latestAttendance) return latestWorkout
  if (!latestWorkout) return latestAttendance
  return latestWorkout.date > latestAttendance.date ? latestWorkout : latestAttendance
}

function StudentHomePage() {
  const { profile } = useAuth()
  const { student, ct, attendance, classes, fees, workouts, loading } = useStudentData()
  if (!student || !profile) return null

  const weeklyGoal = Math.max(1, student.frequencia_semanal_meta)
  const weekCount = countThisWeek(attendance)
  const streak = getWeeklyStreak(attendance, weeklyGoal)
  const monthCount = monthsBetween(student.data_ultima_graduacao)
  const progress = Math.min(100, Math.round((student.graus_atuais / 4) * 100))
  const nextRank = nextGraduation(
    student.graduacao_atual,
    student.modalidade,
    ct?.regras_graduacao ?? {},
  )
  const activity = lastActivity(attendance, workouts)
  const greetingName = (student.nome || profile.nome).split(/\s+/)[0]
  const nextClasses = getUpcomingClasses(classes)
  const latestFee = fees[0]
  const financeStatus = latestFee
    ? latestFee.status === 'pago'
      ? 'Em dia'
      : latestFee.status === 'atrasado'
        ? 'Pagamento atrasado'
        : 'Pagamento pendente'
    : 'Sem cobranças cadastradas'

  return (
    <div className="student-page home-page">
      <StudentIdentity />
      <section aria-label="Centro de treinamento" className="ct-welcome-card">
        <div className="ct-welcome-logo">
          {ct?.logo_url
            ? <img alt="" src={ct.logo_url} />
            : <Building2 aria-hidden="true" size={23} />}
        </div>
        <div>
          <p className="eyebrow">Seu centro de treinamento</p>
          <h2>{ct?.nome ?? 'Seu CT'}</h2>
          <p>Bem-vindo ao seu espaço de treino, {greetingName}.</p>
        </div>
      </section>
      <section className="home-greeting">
        <p>Olá, {greetingName}!</p>
        <h1>Pronto para o próximo round?</h1>
        <span className="modality-chip">{student.modalidade}</span>
      </section>

      <section aria-label="Evolução e graduação" className="panel graduation-card">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Sua evolução</p>
            <h2>Graduação</h2>
          </div>
          <Medal className="card-heading-icon" size={20} />
        </div>
        <div className="graduation-meter">
          <div className="graduation-meter-head">
            <strong>{student.graduacao_atual}</strong>
            <span>{progress}%</span>
          </div>
          <div
            aria-label={`Progresso de graus: ${progress}%`}
            className="progress-track"
            role="progressbar"
            aria-valuemax={100}
            aria-valuemin={0}
            aria-valuenow={progress}
          >
            <span style={{ width: `${progress}%` }} />
          </div>
          <div className="graduation-meter-foot">
            <span>Próxima: {nextRank}</span>
            <span>{student.graus_atuais}/4 graus</span>
          </div>
        </div>
        <div className="graduation-stats">
          <div>
            <span className="stat-value">{attendance.length}</span>
            <span className="stat-label">presenças acumuladas</span>
          </div>
          <div>
            <span className="stat-value">
              {monthCount === null ? '—' : monthCount === 0 ? 'Este mês' : `${monthCount} meses`}
            </span>
            <span className="stat-label">desde a última graduação</span>
          </div>
        </div>
      </section>

      <section className="streak-row" aria-label="Ofensiva semanal">
        <div className="panel streak-card">
          <Flame className="streak-flame" size={20} fill="currentColor" />
          <div>
            <strong>{streak} {streak === 1 ? 'semana' : 'semanas'}</strong>
            <span>consecutivas</span>
          </div>
        </div>
        <div className="panel weekly-goal-card">
          <div className="goal-progress-copy">
            <strong>{weekCount}/{weeklyGoal}</strong>
            <span>da meta semanal</span>
          </div>
          <div className="mini-progress">
            <span style={{ width: `${Math.min(100, (weekCount / weeklyGoal) * 100)}%` }} />
          </div>
        </div>
      </section>

      <section className="panel latest-workout">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Seu ritmo</p>
            <h2>{activity?.label ?? 'Seu próximo treino começa aqui'}</h2>
          </div>
          <Trophy className="card-heading-icon" size={19} />
        </div>
        {activity ? (
          <>
            <div className="workout-stats">
              <div><strong>{activity.duration} min</strong><span>Duração</span></div>
              <div><strong>{activity.modality}</strong><span>Modalidade</span></div>
              <div><strong>{weekCount}/{weeklyGoal}</strong><span>Semana</span></div>
            </div>
            <p className="latest-workout-date">{formatDate(dateKey(activity.date), { day: '2-digit', month: 'short' })}</p>
          </>
        ) : (
          <p className="empty-copy">Registre sua primeira presença para acompanhar sua evolução por aqui.</p>
        )}
        <NavLink className="button-link" to="/aluno/agenda">
          Ver detalhes <ArrowRight size={15} />
        </NavLink>
      </section>

      <section className="home-shortcut-row">
        <NavLink className="shortcut-card" to="/aluno/agenda">
          <CalendarDays size={18} />
          <span>Próximas aulas</span>
          <ChevronRight size={16} />
        </NavLink>
        <NavLink className="shortcut-card" to="/cronometro">
          <Timer size={18} />
          <span>Iniciar cronômetro</span>
          <ChevronRight size={16} />
        </NavLink>
      </section>
      <section aria-label="Próximas aulas" className="panel upcoming-classes">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Na agenda</p>
            <h2>Próximas aulas</h2>
          </div>
          <CalendarDays className="card-heading-icon" size={19} />
        </div>
        {nextClasses.length > 0 ? (
          <div className="upcoming-class-list">
            {nextClasses.map(({ item, startsAt }) => (
              <article className="schedule-card" key={`${item.id}-${startsAt.toISOString()}`}>
                <span className="schedule-icon"><Clock3 size={17} /></span>
                <div className="schedule-main">
                  <strong>{item.nome}</strong>
                  <span>
                    {item.modalidade} · {new Intl.DateTimeFormat('pt-BR', {
                      weekday: 'short',
                      day: '2-digit',
                      month: 'short',
                    }).format(startsAt)}
                  </span>
                </div>
                <time dateTime={`${dateKey(startsAt)}T${item.horario_inicio}`}>
                  {item.horario_inicio.slice(0, 5)}
                </time>
              </article>
            ))}
          </div>
        ) : (
          <p className="empty-copy">Seu CT ainda não publicou os horários das aulas.</p>
        )}
        <NavLink className="profile-action-link" to="/aluno/agenda">
          Abrir agenda <ArrowRight size={15} />
        </NavLink>
      </section>
      <section aria-label="Status financeiro" className="panel finance-status-card">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Financeiro</p>
            <h2>{financeStatus}</h2>
          </div>
          <CreditCard className="card-heading-icon" size={19} />
        </div>
        <p className="empty-copy">
          {latestFee
            ? `Mensalidade com vencimento em ${formatDate(latestFee.data_vencimento)}.`
            : 'Quando o CT cadastrar uma mensalidade, o status será exibido aqui.'}
        </p>
        <NavLink className="profile-action-link" to="/aluno/perfil">
          Ver financeiro <ArrowRight size={15} />
        </NavLink>
      </section>
      {loading && <span className="sr-only">Atualizando informações.</span>}
    </div>
  )
}

function normalizeWeekday(value: string) {
  return value
    .trim()
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

function classOccursOnDate(item: Turma, date: Date) {
  const aliases = [
    ['domingo', 'dom', '0'],
    ['segunda', 'segunda-feira', 'seg', '1'],
    ['terca', 'terca-feira', 'ter', '2'],
    ['quarta', 'quarta-feira', 'qua', '3'],
    ['quinta', 'quinta-feira', 'qui', '4'],
    ['sexta', 'sexta-feira', 'sex', '5'],
    ['sabado', 'sab', '6'],
  ]
  const dayAliases = aliases[date.getDay()].map(normalizeWeekday)
  return item.dias_semana.some((day) => dayAliases.includes(normalizeWeekday(day)))
}

function getUpcomingClasses(classes: Turma[], now = new Date()) {
  const results: Array<{ item: Turma; startsAt: Date }> = []
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  for (let offset = 0; offset <= 7; offset += 1) {
    const date = new Date(today)
    date.setDate(today.getDate() + offset)

    for (const item of classes) {
      if (!classOccursOnDate(item, date)) continue
      const [hours, minutes] = item.horario_inicio.split(':').map(Number)
      if (!Number.isInteger(hours) || !Number.isInteger(minutes)) continue

      const startsAt = new Date(date)
      startsAt.setHours(hours, minutes, 0, 0)
      if (startsAt >= now) results.push({ item, startsAt })
    }
  }

  return results
    .sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime())
    .slice(0, 3)
}

function CalendarDay({
  date,
  currentMonth,
  selected,
  hasPresence,
  hasClass,
  hasEvent,
  onSelect,
}: {
  date: Date
  currentMonth: number
  selected: boolean
  hasPresence: boolean
  hasClass: boolean
  hasEvent: boolean
  onSelect: (date: Date) => void
}) {
  const outsideMonth = date.getMonth() !== currentMonth
  const today = dateKey(date) === dateKey(new Date())
  return (
    <button
      aria-label={`${date.getDate()} de ${date.toLocaleDateString('pt-BR', { month: 'long' })}${hasPresence ? ', presença registrada' : ''}${hasClass ? ', aula' : ''}${hasEvent ? ', evento' : ''}`}
      aria-pressed={selected}
      className={[
        'calendar-day',
        outsideMonth ? 'is-outside' : '',
        selected ? 'is-selected' : '',
        today ? 'is-today' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => onSelect(date)}
      type="button"
    >
      <span>{date.getDate()}</span>
      <span className="calendar-markers" aria-hidden="true">
        {hasPresence && <i className="marker-presence" />}
        {hasClass && <i className="marker-class" />}
        {hasEvent && <i className="marker-event" />}
      </span>
    </button>
  )
}

function StudentAgendaPage() {
  const { attendance, classes, announcements } = useStudentData()
  const [selectedDate, setSelectedDate] = useState(() => new Date())
  const [view, setView] = useState<'mensal' | 'semanal'>('mensal')
  const monthStart = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
  const monthTitle = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(monthStart)

  const calendarDays = useMemo(() => {
    const first = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1)
    const start = new Date(first)
    start.setDate(first.getDate() - ((first.getDay() + 6) % 7))
    const length = view === 'mensal' ? 42 : 7
    const weekStart = view === 'semanal' ? getMonday(selectedDate) : start
    return Array.from({ length }, (_, index) => {
      const date = new Date(weekStart)
      date.setDate(weekStart.getDate() + index)
      return date
    })
  }, [selectedDate, view])

  const selectedKey = dateKey(selectedDate)
  const selectedAttendance = attendance.filter((item) => item.data === selectedKey)
  const selectedClasses = classes.filter((item) => classOccursOnDate(item, selectedDate))
  const selectedEvents = announcements.filter((item) => item.data_evento === selectedKey)
  const headings = view === 'mensal'
    ? ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM']
    : ['SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB', 'DOM']

  function changeMonth(direction: number) {
    setSelectedDate((current) => new Date(current.getFullYear(), current.getMonth() + direction, 1))
  }

  function changeWeek(direction: number) {
    setSelectedDate((current) => {
      const next = new Date(current)
      next.setDate(next.getDate() + direction * 7)
      return next
    })
  }

  return (
    <div className="student-page agenda-page">
      <PageHeader title="Agenda" eyebrow="Sua semana em movimento">
        <CalendarRange className="page-header-icon" size={21} />
      </PageHeader>
      <div className="segmented-control" aria-label="Visualização da agenda">
        <button
          aria-pressed={view === 'semanal'}
          className={view === 'semanal' ? 'is-selected' : ''}
          onClick={() => setView('semanal')}
          type="button"
        >
          Semanal
        </button>
        <button
          aria-pressed={view === 'mensal'}
          className={view === 'mensal' ? 'is-selected' : ''}
          onClick={() => setView('mensal')}
          type="button"
        >
          Mensal
        </button>
      </div>

      <section className="panel calendar-panel">
        <header className="calendar-heading">
          <button
            aria-label={view === 'mensal' ? 'Mês anterior' : 'Semana anterior'}
            className="icon-button"
            onClick={() => view === 'mensal' ? changeMonth(-1) : changeWeek(-1)}
            type="button"
          >
            <ChevronLeft size={17} />
          </button>
          <h2>{view === 'mensal' ? monthTitle : `Semana de ${formatDate(dateKey(getMonday(selectedDate)), { day: 'numeric', month: 'short' })}`}</h2>
          <button
            aria-label={view === 'mensal' ? 'Próximo mês' : 'Próxima semana'}
            className="icon-button"
            onClick={() => view === 'mensal' ? changeMonth(1) : changeWeek(1)}
            type="button"
          >
            <ChevronRight size={17} />
          </button>
        </header>
        <div className="calendar-grid calendar-weekdays">
          {headings.map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="calendar-grid calendar-dates">
          {calendarDays.map((date) => {
            const key = dateKey(date)
            return (
              <CalendarDay
                currentMonth={selectedDate.getMonth()}
                date={date}
                hasClass={classes.some((item) => classOccursOnDate(item, date))}
                hasEvent={announcements.some((item) => item.data_evento === key)}
                hasPresence={attendance.some((item) => item.data === key)}
                key={key}
                onSelect={setSelectedDate}
                selected={key === selectedKey}
              />
            )
          })}
        </div>
        <div className="calendar-legend">
          <span><i className="marker-presence" /> Presença</span>
          <span><i className="marker-class" /> Aula</span>
          <span><i className="marker-event" /> Evento</span>
        </div>
      </section>

      <section className="agenda-details">
        <div className="section-title-row">
          <div>
            <p className="eyebrow">Dia selecionado</p>
            <h2>{formatDate(selectedKey, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
          </div>
          <span className="agenda-date-chip">{selectedAttendance.length} presença(s)</span>
        </div>
        {selectedEvents.map((event) => (
          <article className="agenda-event-card" key={event.id}>
            <span className="event-accent" />
            <div><strong>{event.titulo}</strong><p>{event.conteudo}</p></div>
          </article>
        ))}
        {selectedClasses.length > 0 ? selectedClasses.map((item) => (
          <article className="schedule-card" key={item.id}>
            <span className="schedule-icon"><Clock3 size={17} /></span>
            <div className="schedule-main">
              <strong>{item.nome}</strong>
              <span>{item.modalidade}</span>
            </div>
            <time>{item.horario_inicio.slice(0, 5)}</time>
          </article>
        )) : (
          <p className="empty-copy">Nenhuma aula prevista para este dia.</p>
        )}
        {selectedAttendance.map((item) => (
          <article className="attendance-chip" key={item.id}>
            <CircleCheck size={15} />
            Presença registrada · {item.duracao_minutos} min
          </article>
        ))}
      </section>
    </div>
  )
}

function StudentAnnouncementsPage() {
  const { announcements } = useStudentData()
  return (
    <div className="student-page announcements-page">
      <PageHeader title="Novidades" eyebrow="Fique por dentro do seu CT">
        <Megaphone className="page-header-icon" size={21} />
      </PageHeader>
      {announcements.length > 0 ? (
        <div className="announcement-list">
          {announcements.map((item) => (
            <article className={`panel announcement-card${item.fixado ? ' is-pinned' : ''}`} key={item.id}>
              <div className="announcement-meta">
                <span>{item.fixado ? 'FIXADO' : 'COMUNICADO'}</span>
                <time>
                  {item.data_evento
                    ? formatDate(item.data_evento, { day: '2-digit', month: 'short' })
                    : formatDate(item.created_at, { day: '2-digit', month: 'short' })}
                </time>
              </div>
              <h2>{item.titulo}</h2>
              <p>{item.conteudo}</p>
              {item.imagem_url && (
                <img
                  alt=""
                  className="announcement-image"
                  loading="lazy"
                  src={item.imagem_url}
                />
              )}
            </article>
          ))}
        </div>
      ) : (
        <section className="panel empty-panel">
          <Megaphone size={24} />
          <h2>Sem novidades por enquanto</h2>
          <p>Quando seu CT publicar um comunicado, ele aparece aqui.</p>
        </section>
      )}
    </div>
  )
}

function StudentProfilePage() {
  const { profile, signOut } = useAuth()
  const { student, ct, graduations, fees, attendance } = useStudentData()
  const [financeTab, setFinanceTab] = useState<'mensalidade' | 'faturas' | 'planos'>('mensalidade')
  if (!student || !profile) return null

  const paidFees = fees.filter((fee) => fee.status === 'pago')
  const displayedFees = financeTab === 'mensalidade'
    ? fees.slice(0, 1)
    : financeTab === 'faturas'
      ? fees
      : fees.filter((fee) => fee.status === 'pendente' || fee.status === 'atrasado')

  return (
    <div className="student-page profile-page">
      <PageHeader title="Meu perfil" eyebrow="Sua jornada no CT">
        <button className="icon-button" onClick={() => void signOut()} title="Sair da conta" type="button">
          <LogOut size={18} />
        </button>
      </PageHeader>

      <section className="panel profile-hero">
        <div className="profile-avatar">
          {student.avatar_url
            ? <img alt="" src={student.avatar_url} />
            : initials(student.nome || profile.nome)}
        </div>
        <div className="profile-identity">
          <h2>{student.nome}</h2>
          <p>Atleta · {student.modalidade}</p>
          <span className="belt-chip">{student.graduacao_atual} · {student.graus_atuais} graus</span>
        </div>
      </section>

      <section className="profile-section">
        <div className="section-title-row">
          <div><p className="eyebrow">Sua jornada</p><h2>Graduações</h2></div>
          <Medal className="page-header-icon" size={20} />
        </div>
        <div className="timeline">
          {graduations.length > 0 ? graduations.map((item) => (
            <article className="timeline-item" key={item.id}>
              <span className="timeline-dot" />
              <div className="timeline-copy">
                <strong>{item.faixa_prajied}</strong>
                <span>{item.modalidade} · {item.graus} graus</span>
                {item.observacoes && <p>{item.observacoes}</p>}
              </div>
              <time>{formatDate(item.data_conquista, { month: 'short', year: 'numeric' })}</time>
            </article>
          )) : (
            <article className="timeline-item">
              <span className="timeline-dot is-current" />
              <div className="timeline-copy">
                <strong>{student.graduacao_atual}</strong>
                <span>Graduação atual · {student.graus_atuais} graus</span>
              </div>
              <time>
                {student.data_ultima_graduacao
                  ? formatDate(student.data_ultima_graduacao, { month: 'short', year: 'numeric' })
                  : 'Atual'}
              </time>
            </article>
          )}
        </div>
      </section>

      <section className="profile-section">
        <div className="section-title-row">
          <div><p className="eyebrow">Conquistas</p><h2>Marcos da jornada</h2></div>
          <Trophy className="page-header-icon" size={20} />
        </div>
        <div className="achievement-row">
          {[
            { label: 'Faixa atual', value: student.graduacao_atual },
            { label: 'Graus', value: `${student.graus_atuais}` },
            { label: 'Presenças', value: `${attendance.length}` },
            { label: 'Frequência', value: `${student.frequencia_semanal_meta}/sem` },
          ].map((achievement) => (
            <div className="achievement" key={achievement.label}>
              <span><Trophy size={17} /></span>
              <strong>{achievement.value}</strong>
              <small>{achievement.label}</small>
            </div>
          ))}
        </div>
      </section>

      <section className="profile-section finance-section">
        <div className="section-title-row">
          <div><p className="eyebrow">Acesso rápido</p><h2>Financeiro</h2></div>
          <CreditCard className="page-header-icon" size={20} />
        </div>
        <div className="finance-tabs" role="tablist" aria-label="Opções financeiras">
          {(['mensalidade', 'faturas', 'planos'] as const).map((tab) => (
            <button
              aria-selected={financeTab === tab}
              className={financeTab === tab ? 'is-selected' : ''}
              key={tab}
              onClick={() => setFinanceTab(tab)}
              role="tab"
              type="button"
            >
              {tab[0].toUpperCase() + tab.slice(1)}
            </button>
          ))}
        </div>
        {displayedFees.length > 0 ? displayedFees.map((fee) => (
          <article className="fee-row" key={fee.id}>
            <span className={`fee-status status-${fee.status}`} />
            <div>
              <strong>
                {financeTab === 'planos' ? student.plano_nome ?? 'Plano ativo' : 'Mensalidade'}
              </strong>
              <span>Vencimento {formatDate(fee.data_vencimento)}</span>
            </div>
            <div className="fee-value">
              <strong>{formatCurrency(fee.valor)}</strong>
              <span>{fee.status}</span>
            </div>
          </article>
        )) : (
          <div className="finance-empty">
            <p>
              {financeTab === 'planos'
                ? student.plano_nome ?? 'Nenhum plano informado'
                : 'Nenhuma cobrança encontrada.'}
            </p>
            {financeTab === 'mensalidade' && paidFees.length > 0 && (
              <span>Último pagamento registrado em {formatDate(paidFees[0].data_pagamento ?? paidFees[0].data_vencimento)}.</span>
            )}
          </div>
        )}
      </section>
      <section aria-labelledby="privacy-controls-title" className="profile-section">
        <div className="section-title-row">
          <div><p className="eyebrow">Seus dados</p><h2 id="privacy-controls-title">Privacidade e consentimentos</h2></div>
        </div>
        <p>
          Biometria facial: {student.consentimento_biometria ? 'consentimento ativo' : 'não autorizada'}.
          {' '}A remoção ou alteração do cadastro facial só pode ser feita pela gestão ou administração do CT.
        </p>
        <p>Uso de imagem: {student.consentimento_imagem ? 'autorizado' : 'não autorizado'}.</p>
        <p>Declaração de aptidão física: {student.termo_aptidao_fisica ? 'registrada' : 'não registrada'}.</p>
      </section>
      {ct && (
        <section aria-labelledby="company-details-title" className="profile-section">
          <div className="section-title-row">
            <div><p className="eyebrow">Transparência</p><h2 id="company-details-title">Dados do centro de treinamento</h2></div>
          </div>
          <CompanyDetails values={ct} />
          {ct.email_dpo && <a href={`mailto:${ct.email_dpo}`}>Contatar encarregado de dados</a>}
        </section>
      )}
      <section aria-label="Informações de privacidade" className="profile-section">
        <h2>Seus direitos e informações legais</h2>
        <p><Link to="/privacidade">Consulte a Política de Privacidade</Link> para exercer seus direitos como titular.</p>
        <LegalFooterLinks />
        <CookiePreferencesButton />
      </section>
    </div>
  )
}

export function StudentHome() {
  return <StudentHomePage />
}

export function StudentAgenda() {
  return <StudentAgendaPage />
}

export function StudentAnnouncements() {
  return <StudentAnnouncementsPage />
}

export function StudentProfile() {
  return <StudentProfilePage />
}
