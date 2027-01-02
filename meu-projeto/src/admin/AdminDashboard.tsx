import { useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  Flame,
  Plus,
  ShoppingBag,
  Timer,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import type { Database, Json } from '../lib/database.types'
import './AdminDashboard.css'

type Fee = Database['public']['Tables']['mensalidades']['Row']
type Sale = Database['public']['Tables']['vendas']['Row']
type Student = Pick<
  Database['public']['Tables']['alunos']['Row'],
  | 'id'
  | 'nome'
  | 'modalidade'
  | 'graduacao_atual'
  | 'graus_atuais'
  | 'status'
  | 'frequencia_semanal_meta'
  | 'data_ultima_graduacao'
  | 'created_at'
  | 'termo_aptidao_fisica'
>
type Class = Database['public']['Tables']['turmas']['Row']
type Attendance = Pick<
  Database['public']['Tables']['presencas']['Row'],
  'id' | 'aluno_id' | 'data' | 'created_at'
>

type Activity = {
  id: string
  description: string
  detail: string
  createdAt: Date
  kind: 'presence' | 'sale' | 'payment' | 'student'
}

type FinanceOverviewRow = Database['public']['Functions']['get_admin_finance_overview']['Returns'][number]
type WeeklyAttendance = Database['public']['Functions']['get_admin_weekly_attendance']['Returns'][number]

function dateOnly(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

type DashboardData = {
  fees: Fee[]
  sales: Sale[]
  students: Student[]
  recentStudents: Pick<Student, 'id' | 'nome' | 'created_at'>[]
  attendanceStudentNames: Record<string, string>
  activeStudentCount: number
  classes: Class[]
  attendanceCount: number
  recentAttendance: Attendance[]
  weekAttendance: WeeklyAttendance[]
  finance: FinanceOverviewRow | null
  rules: Json
}

const initialData: DashboardData = {
  fees: [],
  sales: [],
  students: [],
  recentStudents: [],
  attendanceStudentNames: {},
  activeStudentCount: 0,
  classes: [],
  attendanceCount: 0,
  recentAttendance: [],
  weekAttendance: [],
  finance: null,
  rules: {},
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function formatShortDate(value: Date) {
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short' }).format(value)
}

function mondayDate() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return dateOnly(date)
}

function getWeekdayAliases(weekday: number) {
  const aliases = [
    ['domingo', 'dom', '0'],
    ['segunda', 'segunda-feira', 'seg', '1'],
    ['terca', 'terca-feira', 'ter', '2'],
    ['quarta', 'quarta-feira', 'qua', '3'],
    ['quinta', 'quinta-feira', 'qui', '4'],
    ['sexta', 'sexta-feira', 'sex', '5'],
    ['sabado', 'sab', '6'],
  ]
  return aliases[weekday].map((day) => day
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase())
}

function occursToday(days: string[], weekday: number) {
  const today = getWeekdayAliases(weekday)
  return days.some((day) => {
    const normalized = day.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    return today.includes(normalized) || today.some((alias) => normalized.startsWith(alias))
  })
}

function configuredRanks(rules: Json, modality: string) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return []
  const configuration = (rules as Record<string, Json>)[modality]
  const ranks = Array.isArray(configuration)
    ? configuration
    : configuration && typeof configuration === 'object' && !Array.isArray(configuration)
      ? (configuration as Record<string, Json>).faixas
      : null
  return Array.isArray(ranks) ? ranks.filter((rank): rank is string => typeof rank === 'string') : []
}

export function AdminDashboardPage() {
  const { profile } = useAuth()
  const isOwner = profile?.role === 'dono'
  const [today] = useState(() => dateOnly())
  const [weekday] = useState(() => new Date().getDay())
  const [data, setData] = useState<DashboardData>(initialData)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    async function loadDashboard() {
      if (!profile?.ct_id) {
        setLoading(false)
        setError('Seu perfil não está vinculado a um CT.')
        return
      }

      setLoading(true)
      setError(null)
      const monthStart = `${today.slice(0, 7)}-01`
      const feeRequest = isOwner
        ? supabase.from('mensalidades').select('*').eq('ct_id', profile.ct_id)
          .eq('status', 'pago').gte('data_pagamento', monthStart)
          .order('data_pagamento', { ascending: false }).limit(8)
        : Promise.resolve({ data: [] as Fee[], error: null })
      const saleRequest = isOwner
        ? supabase.from('vendas').select('*').eq('ct_id', profile.ct_id)
          .gte('data_venda', monthStart).order('data_venda', { ascending: false }).limit(8)
        : Promise.resolve({ data: [] as Sale[], error: null })
      const financeRequest = isOwner
        ? supabase.rpc('get_admin_finance_overview', {
          p_ct_id: profile.ct_id,
          p_today: today,
          p_chart_start: monthStart,
          p_chart_monthly: true,
        })
        : Promise.resolve({ data: [] as FinanceOverviewRow[], error: null })
      try {
        const [
          ctResult,
          feeResult,
          saleResult,
          studentResult,
          recentStudentsResult,
          activeStudentCountResult,
          classResult,
          attendanceResult,
          recentAttendanceResult,
          weekAttendanceResult,
          financeResult,
        ] = await Promise.all([
          supabase.from('cts').select('regras_graduacao').eq('id', profile.ct_id).single(),
          feeRequest,
          saleRequest,
          fetchAllPages((from, to) => supabase.from('alunos').select(
            'id, nome, modalidade, graduacao_atual, graus_atuais, status, frequencia_semanal_meta, data_ultima_graduacao, created_at, termo_aptidao_fisica',
          ).eq('ct_id', profile.ct_id)
            .eq('status', 'ativo')
            .order('created_at', { ascending: false }).order('id', { ascending: true })
            .range(from, to)),
          supabase.from('alunos').select('id, nome, created_at')
            .eq('ct_id', profile.ct_id).gte('created_at', `${monthStart}T00:00:00`)
            .order('created_at', { ascending: false }).order('id', { ascending: true }).limit(4),
          supabase.from('alunos').select('id', { count: 'exact', head: true })
            .eq('ct_id', profile.ct_id).eq('status', 'ativo'),
          fetchAllPages((from, to) => supabase.from('turmas').select('*').eq('ct_id', profile.ct_id)
            .eq('ativa', true).order('horario_inicio').order('id', { ascending: true }).range(from, to)),
          supabase.from('presencas').select('id', { count: 'exact', head: true })
            .eq('ct_id', profile.ct_id).gte('data', monthStart),
          supabase.from('presencas').select('id, aluno_id, data, created_at')
            .eq('ct_id', profile.ct_id).gte('data', monthStart)
            .order('created_at', { ascending: false }).limit(8),
          fetchAllPages((from, to) => supabase.rpc('get_admin_weekly_attendance', {
            p_ct_id: profile.ct_id,
            p_week_start: mondayDate(),
          }).order('aluno_id', { ascending: true }).range(from, to)),
          financeRequest,
        ])

        const queryError = [
          ctResult.error,
          feeResult.error,
          saleResult.error,
          studentResult.error,
          recentStudentsResult.error,
          activeStudentCountResult.error,
          classResult.error,
          attendanceResult.error,
          recentAttendanceResult.error,
          weekAttendanceResult.error,
          financeResult.error,
        ].find(Boolean)
        const financeRows = financeResult.data ?? []
        if (queryError) throw queryError
        if (
          !ctResult.data
          || !feeResult.data
          || !saleResult.data
          || !studentResult.data
          || !recentStudentsResult.data
          || !classResult.data
          || !recentAttendanceResult.data
          || !weekAttendanceResult.data
          || (isOwner && financeRows.length === 0)
        ) {
          throw new Error('Uma consulta do painel não retornou dados válidos.')
        }

        const attendanceStudentIds = [...new Set(recentAttendanceResult.data.map((item) => item.aluno_id))]
        const attendanceStudentsResult = attendanceStudentIds.length > 0
          ? await supabase.from('alunos').select('id, nome')
            .eq('ct_id', profile.ct_id).in('id', attendanceStudentIds)
          : { data: [], error: null }
        if (attendanceStudentsResult.error) throw attendanceStudentsResult.error

        if (active) {
          setData({
            fees: feeResult.data,
            sales: saleResult.data,
            students: studentResult.data,
            recentStudents: recentStudentsResult.data,
            attendanceStudentNames: Object.fromEntries(
              attendanceStudentsResult.data.map((student) => [student.id, student.nome]),
            ),
            activeStudentCount: activeStudentCountResult.count ?? 0,
            classes: classResult.data,
            attendanceCount: attendanceResult.count ?? 0,
            recentAttendance: recentAttendanceResult.data,
            weekAttendance: weekAttendanceResult.data,
            finance: isOwner ? financeRows[0] ?? null : null,
            rules: ctResult.data.regras_graduacao,
          })
        }
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError, 'Não foi possível carregar o painel.'))
      } finally {
        if (active) setLoading(false)
      }
    }

    void loadDashboard()
    return () => {
      active = false
    }
  }, [isOwner, profile?.ct_id, reloadKey, today])

  const activeStudents = data.activeStudentCount
  const monthStart = `${today.slice(0, 7)}-01`
  const received = data.finance?.received_this_month ?? 0
  const outstanding = data.finance?.open_amount ?? 0
  const overdue = data.finance?.overdue_amount ?? 0
  const totalMonthSales = data.finance?.sales_this_month ?? 0

  const activities = useMemo((): Activity[] => {
    const feeEvents: Activity[] = isOwner ? data.fees
      .filter((fee) => fee.status === 'pago' && (fee.data_pagamento ?? '') >= monthStart)
      .map((fee) => ({
        id: `fee-${fee.id}`,
        description: 'Mensalidade recebida',
        detail: formatCurrency(Number(fee.valor)),
        createdAt: new Date(`${fee.data_pagamento ?? fee.data_vencimento}T12:00:00`),
        kind: 'payment',
      })) : []
    const saleEvents: Activity[] = isOwner ? data.sales.map((sale) => ({
      id: `sale-${sale.id}`,
      description: 'Venda registrada',
      detail: `${sale.descricao} · ${formatCurrency(Number(sale.valor))}`,
      createdAt: new Date(`${sale.data_venda}T12:00:00`),
      kind: 'sale',
    })) : []
    const newStudents: Activity[] = data.recentStudents.map((student) => ({
      id: `student-${student.id}`,
      description: 'Novo cadastro de aluno',
      detail: student.nome,
      createdAt: new Date(student.created_at),
      kind: 'student',
    }))
    const attendanceEvents: Activity[] = data.recentAttendance.map((attendance) => ({
      id: `attendance-${attendance.id}`,
      description: 'Presença registrada',
      detail: data.attendanceStudentNames[attendance.aluno_id] ?? 'Aluno do CT',
      createdAt: new Date(attendance.created_at),
      kind: 'presence',
    }))
    return [...feeEvents, ...saleEvents, ...newStudents, ...attendanceEvents]
      .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
      .slice(0, 6)
  }, [data.attendanceStudentNames, data.fees, data.recentAttendance, data.recentStudents, data.sales, isOwner, monthStart])

  const todayClasses = data.classes.filter((item) => occursToday(item.dias_semana, weekday))
  const weeklyCounts = new Map(data.weekAttendance.map(({ aluno_id, attendance_count }) => [aluno_id, attendance_count]))
  const graduationRadar = data.students
    .filter((student) => student.status === 'ativo')
    .map((student) => {
      const ranks = configuredRanks(data.rules, student.modalidade)
      const rankIndex = ranks.findIndex(
        (rank) => rank.toLocaleLowerCase('pt-BR') === student.graduacao_atual.toLocaleLowerCase('pt-BR'),
      )
      const attendance = weeklyCounts.get(student.id) ?? 0
      const readyChecks = Number(student.termo_aptidao_fisica)
        + Number(attendance >= student.frequencia_semanal_meta)
        + Number(ranks.length > 0 && rankIndex >= 0)
        + Number(student.graus_atuais >= 4)
      return {
        student,
        attendance,
        readyChecks,
        nextRank: rankIndex >= 0 ? ranks[rankIndex + 1] ?? null : null,
      }
    })
    .filter((entry) => entry.readyChecks >= 2)
    .sort((left, right) => right.readyChecks - left.readyChecks)
    .slice(0, 5)

  const monthlyRevenue = received + totalMonthSales
  const monthName = [
    'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
    'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
  ][Number(today.slice(5, 7)) - 1]
  const monthLabel = `${monthName} de ${today.slice(0, 4)}`

  return (
    <div className="admin-dashboard-page">
      <div className="admin-page-heading">
        <div>
          <p className="admin-section-kicker">VISÃO GERAL</p>
          <h2>Seu CT em números</h2>
          <p>Acompanhe o ritmo do centro de treinamento hoje.</p>
        </div>
        <button
          className="admin-refresh-button"
          disabled={loading}
          onClick={() => setReloadKey((key) => key + 1)}
          type="button"
        >
          Atualizar dados
        </button>
      </div>

      {error && (
        <div className="admin-page-alert" role="alert">
          <strong>Não foi possível carregar alguns dados.</strong>
          <span>{error}</span>
        </div>
      )}

      <section aria-label={isOwner ? 'Indicadores financeiros e de alunos' : 'Indicadores de alunos'} className="admin-kpi-grid">
        {isOwner && (
          <>
            <KpiCard label="Receita recebida" value={formatCurrency(received)} helper={`Mensalidades · ${monthLabel}`} tone="green" Icon={ArrowUpRight} loading={loading} />
            <KpiCard label="Receita a receber" value={formatCurrency(outstanding)} helper="Mensalidades pendentes" tone="neutral" Icon={CreditCard} loading={loading} />
            <KpiCard label="Atrasados" value={formatCurrency(overdue)} helper="Mensalidades vencidas" tone="red" Icon={ArrowDownRight} loading={loading} />
          </>
        )}
        <KpiCard label="Alunos ativos" value={String(activeStudents)} helper="Matrículas ativas" tone="neutral" Icon={Users} loading={loading} />
      </section>

      <section className="admin-dashboard-grid">
        <article className="admin-widget admin-activity-widget">
          <WidgetHeading kicker="ACONTECEU NO CT" title="Atividades recentes" />
          {activities.length > 0 ? (
            <ul className="admin-activity-list">
              {activities.map((activity) => (
                <li className="admin-activity-item" key={activity.id}>
                  <span className={`admin-activity-icon is-${activity.kind}`}>
                    {activity.kind === 'payment' ? <CreditCard size={16} />
                      : activity.kind === 'sale' ? <ShoppingBag size={16} />
                        : activity.kind === 'student' ? <Users size={16} />
                          : <CheckCircle2 size={16} />}
                  </span>
                  <div className="admin-activity-copy">
                    <strong>{activity.description}</strong>
                    <span>{activity.detail}</span>
                  </div>
                  <time>{formatShortDate(activity.createdAt)}</time>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyWidget copy="Ainda não há movimentações registradas neste mês." />
          )}
        </article>

        <article className="admin-widget">
          <WidgetHeading kicker="PRÓXIMA GRADUAÇÃO" title="Radar de graduação" />
          {graduationRadar.length > 0 ? (
            <div className="admin-radar-list">
              {graduationRadar.map(({ student, attendance, readyChecks, nextRank }) => (
                <div className="admin-radar-item" key={student.id}>
                  <div className="admin-radar-avatar">{student.nome.slice(0, 1).toUpperCase()}</div>
                  <div className="admin-radar-copy">
                    <strong>{student.nome}</strong>
                    <span>{student.modalidade} · {student.graduacao_atual} · {student.graus_atuais} graus</span>
                    <div className="admin-radar-progress">
                      <span style={{ width: `${readyChecks * 25}%` }} />
                    </div>
                    <small>{readyChecks}/4 itens · {attendance}/{student.frequencia_semanal_meta} treinos nesta semana{nextRank ? ` · próxima: ${nextRank}` : ''}</small>
                  </div>
                  {readyChecks === 4
                    ? <span className="admin-ready-badge">CHECKLIST OK</span>
                    : <span className="admin-prep-badge">PRÓXIMO</span>}
                </div>
              ))}
              <Link className="admin-widget-link" to="/admin/graduacao">
                Abrir fila de graduação <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <EmptyWidget copy="Configure os requisitos de graduação do CT para acompanhar a preparação dos alunos." />
          )}
        </article>

        <article className="admin-widget">
          <WidgetHeading kicker="HOJE NO CT" title="Agenda do dia" />
          {todayClasses.length > 0 ? (
            <div className="admin-today-list">
              {todayClasses.map((item) => (
                <div className="admin-today-class" key={item.id}>
                  <time>{item.horario_inicio.slice(0, 5)}</time>
                  <span className="admin-schedule-bar" />
                  <div>
                    <strong>{item.nome}</strong>
                    <span>{item.modalidade} · até {item.horario_fim.slice(0, 5)}</span>
                  </div>
                </div>
              ))}
              <Link className="admin-widget-link" to="/admin/turmas">
                Ver grade completa <ArrowRight size={14} />
              </Link>
            </div>
          ) : (
            <EmptyWidget copy="Nenhuma turma cadastrada para hoje." action={<Link to="/admin/turmas">Organizar grade</Link>} />
          )}
        </article>

        {isOwner && (
          <article className="admin-widget admin-month-widget">
            <WidgetHeading kicker="MÊS ATUAL" title="Financeiro — resumo" />
            <div className="admin-month-total">
              <span>Receita contabilizada</span>
              <strong>{loading ? '—' : formatCurrency(monthlyRevenue)}</strong>
            </div>
            <div className="admin-month-breakdown">
              <div><span>Mensalidades recebidas</span><strong>{formatCurrency(received)}</strong></div>
              <div><span>Vendas registradas</span><strong>{formatCurrency(totalMonthSales)}</strong></div>
              <div><span>Presenças no período</span><strong>{data.attendanceCount}</strong></div>
            </div>
            <Link className="admin-widget-link" to="/admin/financeiro">
              Abrir financeiro <ArrowRight size={14} />
            </Link>
          </article>
        )}

        <article className="admin-widget admin-quick-widget">
          <WidgetHeading kicker="ATALHOS" title="Ações rápidas" />
          <div className="admin-quick-actions">
            <Link to="/admin/alunos/convidar"><Plus size={17} /><span><strong>Novo aluno</strong><small>Convide para o app</small></span><ArrowRight size={15} /></Link>
            {isOwner && <Link to="/admin/financeiro?acao=venda"><ShoppingBag size={17} /><span><strong>Registrar venda</strong><small>Produto ou serviço</small></span><ArrowRight size={15} /></Link>}
            <Link to="/totem"><Timer size={17} /><span><strong>Abrir totem</strong><small>Check-in facial</small></span><ArrowRight size={15} /></Link>
            <Link to="/admin/turmas"><CalendarDays size={17} /><span><strong>Fazer chamada</strong><small>Presenças de hoje</small></span><ArrowRight size={15} /></Link>
          </div>
        </article>
      </section>
    </div>
  )
}

function KpiCard({
  label,
  value,
  helper,
  tone,
  Icon,
  loading,
}: {
  label: string
  value: string
  helper: string
  tone: 'green' | 'red' | 'neutral'
  Icon: typeof ArrowUpRight
  loading: boolean
}) {
  return (
    <article className={`admin-kpi-card tone-${tone}`}>
      <div className="admin-kpi-top">
        <span>{label}</span>
        <span className="admin-kpi-icon"><Icon size={17} /></span>
      </div>
      <strong>{loading ? '—' : value}</strong>
      <small>{helper}</small>
    </article>
  )
}

function WidgetHeading({ kicker, title }: { kicker: string; title: string }) {
  return (
    <header className="admin-widget-heading">
      <div>
        <p>{kicker}</p>
        <h3>{title}</h3>
      </div>
      <span className="admin-widget-accent" />
    </header>
  )
}

function EmptyWidget({ copy, action }: { copy: string; action?: ReactNode }) {
  return (
    <div className="admin-widget-empty">
      <Flame size={19} />
      <p>{copy}</p>
      {action}
    </div>
  )
}
