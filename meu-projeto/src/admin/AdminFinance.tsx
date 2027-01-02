import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  CircleDollarSign,
  CreditCard,
  Plus,
  Search,
  TrendingUp,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import './AdminFinance.css'

type Fee = Database['public']['Tables']['mensalidades']['Row']
type Sale = Database['public']['Tables']['vendas']['Row']
type Student = Pick<Database['public']['Tables']['alunos']['Row'], 'id' | 'nome' | 'modalidade' | 'plano_nome'>
type FinanceOverviewRow = Database['public']['Functions']['get_admin_finance_overview']['Returns'][number]
type Tab = 'mensalidades' | 'vendas' | 'cobrancas' | 'alertas'
type Period = '7D' | '30D' | '3M' | '6M' | '12M'
type PaymentMethod = 'pix' | 'cartao' | 'dinheiro' | 'boleto'
type DialogMode = 'fee' | 'sale'

const periods: Period[] = ['7D', '30D', '3M', '6M', '12M']
const tabs: { id: Tab; label: string }[] = [
  { id: 'mensalidades', label: 'Mensalidades' },
  { id: 'vendas', label: 'Vendas avulsas' },
  { id: 'cobrancas', label: 'Cobranças' },
  { id: 'alertas', label: 'Alertas' },
]
const methodLabels: Record<PaymentMethod, string> = {
  pix: 'Pix',
  cartao: 'Cartão',
  dinheiro: 'Dinheiro',
  boleto: 'Boleto',
}
const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

function localDate(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dateLabel(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString('pt-BR')
}

function feeStatus(fee: Fee, today: string) {
  if (fee.status === 'pago') return 'pago'
  return fee.data_vencimento < today ? 'atrasado' : 'pendente'
}

function methodName(method: string | null) {
  return method && method in methodLabels
    ? methodLabels[method as PaymentMethod]
    : 'Não informado'
}

function startOfPeriod(period: Period, now: Date) {
  const start = new Date(now)
  if (period === '7D') start.setDate(start.getDate() - 6)
  else if (period === '30D') start.setDate(start.getDate() - 29)
  else {
    start.setDate(1)
    start.setMonth(start.getMonth() - Number.parseInt(period, 10) + 1)
  }
  start.setHours(0, 0, 0, 0)
  return start
}

function dateRangeForChart(period: Period, today: string) {
  const now = new Date(`${today}T23:59:59`)
  const start = startOfPeriod(period, now)
  const monthly = period === '3M' || period === '6M' || period === '12M'
  const buckets: { key: string; label: string; amount: number }[] = []

  if (monthly) {
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1)
    const end = new Date(now.getFullYear(), now.getMonth(), 1)
    while (cursor <= end) {
      buckets.push({
        key: `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`,
        label: cursor.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''),
        amount: 0,
      })
      cursor.setMonth(cursor.getMonth() + 1)
    }
  } else {
    const cursor = new Date(start)
    while (cursor <= now) {
      buckets.push({
        key: localDate(cursor),
        label: period === '7D'
          ? cursor.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')
          : String(cursor.getDate()).padStart(2, '0'),
        amount: 0,
      })
      cursor.setDate(cursor.getDate() + 1)
    }
  }
  return { start, buckets, monthly }
}

function SvgTrendChart({ chart, period, today }: { chart: FinanceOverviewRow[]; period: Period; today: string }) {
  const { buckets } = dateRangeForChart(period, today)
  const bucketIndex = new Map(buckets.map((bucket, index) => [bucket.key, index]))
  chart.forEach((row) => {
    const index = bucketIndex.get(row.chart_key)
    if (index !== undefined) buckets[index].amount = row.chart_amount
  })

  const plot = { left: 44, right: 704, top: 16, bottom: 184 }
  const maximum = Math.max(100, ...buckets.map((bucket) => bucket.amount))
  const points = buckets.map((bucket, index) => ({
    x: buckets.length === 1
      ? (plot.left + plot.right) / 2
      : plot.left + (index / (buckets.length - 1)) * (plot.right - plot.left),
    y: plot.bottom - (bucket.amount / maximum) * (plot.bottom - plot.top),
  }))
  const line = points.map((point) => `${point.x},${point.y}`).join(' ')
  const area = `${plot.left},${plot.bottom} ${line} ${plot.right},${plot.bottom}`
  const labels = buckets.filter((_, index) =>
    index === 0 || index === buckets.length - 1 || index === Math.floor((buckets.length - 1) / 2),
  )

  return (
    <div className="finance-chart-wrap">
      {buckets.some((bucket) => bucket.amount > 0) ? (
        <svg
          aria-label={`Receita recebida nos últimos ${period}`}
          className="finance-chart"
          preserveAspectRatio="none"
          role="img"
          viewBox="0 0 720 226"
        >
          <defs>
            <linearGradient id="finance-chart-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#ef4444" stopOpacity=".25" />
              <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((lineIndex) => {
            const y = plot.top + (lineIndex / 3) * (plot.bottom - plot.top)
            return <line className="chart-grid-line" key={lineIndex} x1={plot.left} x2={plot.right} y1={y} y2={y} />
          })}
          <polygon fill="url(#finance-chart-fill)" points={area} />
          <polyline className="chart-line" points={line} />
          {points.map((point, index) =>
            buckets[index].amount > 0
              ? <circle className="chart-point" cx={point.x} cy={point.y} key={buckets[index].key} r="3" />
              : null,
          )}
          {labels.map((bucket, index) => {
            const position = bucketIndex.get(bucket.key) ?? 0
            const x = buckets.length === 1
              ? (plot.left + plot.right) / 2
              : plot.left + (position / (buckets.length - 1)) * (plot.right - plot.left)
            return (
              <text className="chart-label" key={bucket.key} textAnchor={index === 0 ? 'start' : index === labels.length - 1 ? 'end' : 'middle'} x={x} y="216">
                {bucket.label}
              </text>
            )
          })}
        </svg>
      ) : (
        <div className="chart-empty">
          <TrendingUp aria-hidden="true" size={20} />
          <span>Sem recebimentos neste período</span>
        </div>
      )}
    </div>
  )
}

function FinanceDialog({
  mode,
  students,
  busy,
  error,
  onClose,
  onSubmit,
}: {
  mode: DialogMode
  students: Student[]
  busy: boolean
  error: string | null
  onClose: () => void
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}) {
  const isFee = mode === 'fee'
  const [studentId, setStudentId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState('equipamento')
  const [method, setMethod] = useState<PaymentMethod>('pix')

  useEffect(() => {
    const timer = window.setTimeout(() => setDate(localDate(new Date())), 0)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div className="finance-dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}>
      <section aria-labelledby="finance-dialog-title" aria-modal="true" className="finance-dialog" role="dialog">
        <header className="finance-dialog-header">
          <div>
            <span className="finance-dialog-kicker">{isFee ? 'Lançamento financeiro' : 'Nova venda'}</span>
            <h2 id="finance-dialog-title">{isFee ? 'Lançar mensalidade' : 'Registrar venda avulsa'}</h2>
          </div>
          <button aria-label="Fechar" className="finance-icon-button" disabled={busy} onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>
        <form className="finance-form" onSubmit={onSubmit}>
          <label>
            <span>{isFee ? 'Aluno' : 'Aluno (opcional)'}</span>
            <select name="studentId" onChange={(event) => setStudentId(event.target.value)} required={isFee} value={studentId}>
              <option value="">{isFee ? 'Selecione um aluno' : 'Venda avulsa sem aluno'}</option>
              {students.map((student) => <option key={student.id} value={student.id}>{student.nome}</option>)}
            </select>
          </label>
          {!isFee && (
            <>
              <label>
                <span>Descrição</span>
                <input name="description" onChange={(event) => setDescription(event.target.value)} required value={description} />
              </label>
              <label>
                <span>Categoria</span>
                <select name="category" onChange={(event) => setCategory(event.target.value)} value={category}>
                  <option value="equipamento">Equipamento</option>
                  <option value="vestuario">Vestuário</option>
                  <option value="evento">Evento</option>
                  <option value="outro">Outro</option>
                </select>
              </label>
            </>
          )}
          <div className="finance-form-row">
            <label>
              <span>Valor (R$)</span>
              <input
                min="0.01"
                name="amount"
                onChange={(event) => setAmount(event.target.value)}
                required
                step="0.01"
                type="number"
                value={amount}
              />
            </label>
            <label>
              <span>{isFee ? 'Vencimento' : 'Data da venda'}</span>
              <input name="date" onChange={(event) => setDate(event.target.value)} required type="date" value={date} />
            </label>
          </div>
          {!isFee && (
            <label>
              <span>Forma de pagamento</span>
              <select name="method" onChange={(event) => setMethod(event.target.value as PaymentMethod)} value={method}>
                <option value="pix">Pix</option>
                <option value="cartao">Cartão</option>
                <option value="dinheiro">Dinheiro</option>
              </select>
            </label>
          )}
          {error && <p className="finance-inline-error" role="alert">{error}</p>}
          <footer className="finance-dialog-actions">
            <button className="finance-button finance-button-muted" disabled={busy} onClick={onClose} type="button">Cancelar</button>
            <button className="finance-button finance-button-primary" disabled={busy} type="submit">
              {busy ? 'Salvando…' : isFee ? 'Criar mensalidade' : 'Registrar venda'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}

export function AdminFinancePage() {
  const { profile, loading: authLoading } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [fees, setFees] = useState<Fee[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  const [students, setStudents] = useState<Student[]>([])
  const [recordsLoading, setRecordsLoading] = useState(true)
  const [overviewLoading, setOverviewLoading] = useState(true)
  const [recordsError, setRecordsError] = useState<string | null>(null)
  const [overviewError, setOverviewError] = useState<string | null>(null)
  const [overview, setOverview] = useState<FinanceOverviewRow[]>([])
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [activeTab, setActiveTab] = useState<Tab>('mensalidades')
  const [period, setPeriod] = useState<Period>('30D')
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('todos')
  const [page, setPage] = useState(0)
  const [dialog, setDialog] = useState<DialogMode | null>(
    () => searchParams.get('acao') === 'venda' ? 'sale' : null,
  )
  const [saving, setSaving] = useState(false)
  const [settlingId, setSettlingId] = useState<string | null>(null)
  const [today, setToday] = useState('')

  useEffect(() => {
    const timer = window.setTimeout(() => setToday(localDate(new Date())), 0)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (searchParams.get('acao') !== 'venda') return
    setSearchParams((current) => {
      const next = new URLSearchParams(current)
      next.delete('acao')
      return next
    }, { replace: true })
  }, [searchParams, setSearchParams])

  useEffect(() => {
    let active = true
    const ctId = profile?.ct_id

    async function loadFinanceRecords() {
      if (!ctId) {
        setRecordsLoading(authLoading)
        if (!authLoading) setRecordsError('Não foi possível identificar o centro de treinamento deste perfil.')
        return
      }

      setRecordsLoading(true)
      setRecordsError(null)
      const historicalStart = new Date()
      historicalStart.setFullYear(historicalStart.getFullYear() - 1)
      const fromDate = localDate(historicalStart)

      try {
        const [feesResult, salesResult, studentsResult] = await Promise.all([
          fetchAllPages((from, to) => supabase
            .from('mensalidades')
            .select('id, ct_id, aluno_id, valor, forma_pagamento, data_vencimento, data_pagamento, status, created_at')
            .eq('ct_id', ctId)
            .gte('data_vencimento', fromDate)
            .order('data_vencimento', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)),
          fetchAllPages((from, to) => supabase
            .from('vendas')
            .select('id, ct_id, aluno_id, descricao, categoria, valor, forma_pagamento, data_venda, created_at')
            .eq('ct_id', ctId)
            .gte('data_venda', fromDate)
            .order('data_venda', { ascending: false })
            .order('id', { ascending: true })
            .range(from, to)),
          fetchAllPages((from, to) => supabase
            .from('alunos')
            .select('id, nome, modalidade, plano_nome')
            .eq('ct_id', ctId)
            .order('nome', { ascending: true })
            .order('id', { ascending: true })
            .range(from, to)),
        ])

        if (feesResult.error) throw feesResult.error
        if (salesResult.error) throw salesResult.error
        if (studentsResult.error) throw studentsResult.error
        if (!active) return
        setFees(feesResult.data)
        setSales(salesResult.data)
        setStudents(studentsResult.data)
      } catch (error) {
        if (active) setRecordsError(getErrorMessage(error))
      } finally {
        if (active) setRecordsLoading(false)
      }
    }

    void loadFinanceRecords()
    return () => {
      active = false
    }
  }, [authLoading, profile?.ct_id, refreshKey])

  useEffect(() => {
    let active = true
    const ctId = profile?.ct_id
    if (!ctId || !today) {
      setOverviewLoading(authLoading || !today)
      setOverview([])
      return () => { active = false }
    }
    const requestCtId = ctId

    async function loadOverview() {
      setOverviewLoading(true)
      setOverviewError(null)
      const { start, monthly } = dateRangeForChart(period, today)
      try {
        const { data, error } = await supabase.rpc('get_admin_finance_overview', {
          p_ct_id: requestCtId,
          p_today: today,
          p_chart_start: localDate(start),
          p_chart_monthly: monthly,
        })
        if (error) throw error
        if (data.length === 0) throw new Error('O resumo financeiro não retornou dados.')
        if (active) setOverview(data)
      } catch (error) {
        if (active) setOverviewError(getErrorMessage(error, 'Não foi possível carregar o resumo financeiro.'))
      } finally {
        if (active) setOverviewLoading(false)
      }
    }

    void loadOverview()
    return () => { active = false }
  }, [authLoading, period, profile?.ct_id, refreshKey, today])

  const loading = recordsLoading || overviewLoading
  const loadError = recordsError ?? overviewError

  const studentsById = useMemo(() => new Map(students.map((student) => [student.id, student.nome])), [students])
  const studentsByIdRecord = useMemo(() => new Map(students.map((student) => [student.id, student])), [students])
  const summary = overview[0]
  const receivedThisMonth = summary?.received_this_month ?? 0
  const openFeeCount = summary?.open_count ?? 0
  const openAmount = summary?.open_amount ?? 0
  const overdueFeeCount = summary?.overdue_count ?? 0
  const overdueAmount = summary?.overdue_amount ?? 0
  const paymentSummary: Record<PaymentMethod, number> = {
    pix: summary?.payment_pix ?? 0,
    cartao: summary?.payment_cartao ?? 0,
    dinheiro: summary?.payment_dinheiro ?? 0,
    boleto: summary?.payment_boleto ?? 0,
  }

  const filteredRows = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR')
    if (activeTab === 'vendas') {
      return sales.filter((sale) => {
        const matchesSearch = !term
          || sale.descricao.toLocaleLowerCase('pt-BR').includes(term)
          || (studentsById.get(sale.aluno_id ?? '') ?? '').toLocaleLowerCase('pt-BR').includes(term)
        const matchesStatus = statusFilter === 'todos' || statusFilter === 'pago'
        return matchesSearch && matchesStatus
      })
    }
    const visibleFees = activeTab === 'cobrancas' || activeTab === 'alertas'
      ? fees.filter((fee) => feeStatus(fee, today) !== 'pago')
      : fees
    return visibleFees.filter((fee) => {
      const name = studentsById.get(fee.aluno_id) ?? 'Aluno não encontrado'
      const status = feeStatus(fee, today)
      const matchesSearch = !term
        || name.toLocaleLowerCase('pt-BR').includes(term)
        || status.includes(term)
      const matchesStatus = statusFilter === 'todos' || status === statusFilter
      const alertEnd = new Date(`${today}T12:00:00`)
      alertEnd.setDate(alertEnd.getDate() + 7)
      const matchesAlert = activeTab !== 'alertas'
        || fee.data_vencimento <= localDate(alertEnd)
      return matchesSearch && matchesStatus && matchesAlert
    })
  }, [activeTab, fees, sales, search, statusFilter, studentsById, today])
  const pageSize = 50
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize))
  const currentPage = Math.min(page, pageCount - 1)
  const pageRows = filteredRows.slice(currentPage * pageSize, (currentPage + 1) * pageSize)

  async function settleFee(fee: Fee) {
    if (!profile?.ct_id) return
    setSettlingId(fee.id)
    setActionError(null)
    setNotice(null)
    const paymentDate = localDate(new Date())
    try {
      const { data, error } = await supabase
        .from('mensalidades')
        .update({ status: 'pago', data_pagamento: paymentDate })
        .eq('id', fee.id)
        .eq('ct_id', profile.ct_id)
        .select('id')
        .maybeSingle()
      if (error) throw error
      if (!data) throw new Error('A mensalidade não foi atualizada. Atualize os dados e tente novamente.')
      setFees((current) => current.map((item) => item.id === fee.id
        ? { ...item, status: 'pago', data_pagamento: paymentDate }
        : item))
      setNotice('Mensalidade marcada como paga.')
    } catch (error) {
      setActionError(getErrorMessage(error))
    } finally {
      setSettlingId(null)
    }
  }

  async function saveEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!dialog || !profile?.ct_id) return
    const form = event.currentTarget
    const data = new FormData(form)
    setSaving(true)
    setActionError(null)
    setNotice(null)
    try {
      if (dialog === 'fee') {
        const studentId = String(data.get('studentId') ?? '')
        const amount = Number(data.get('amount'))
        const date = String(data.get('date') ?? '')
        const { data: created, error } = await supabase
          .from('mensalidades')
          .insert({
            ct_id: profile.ct_id,
            aluno_id: studentId,
            valor: amount,
            data_vencimento: date,
            data_pagamento: null,
            forma_pagamento: null,
            status: 'pendente',
          })
          .select('id, ct_id, aluno_id, valor, forma_pagamento, data_vencimento, data_pagamento, status, created_at')
          .single()
        if (error) throw error
        setFees((current) => [created, ...current])
        setNotice('Mensalidade criada.')
      } else {
        const studentId = String(data.get('studentId') ?? '')
        const amount = Number(data.get('amount'))
        const date = String(data.get('date') ?? '')
        const description = String(data.get('description') ?? '').trim()
        const category = String(data.get('category') ?? 'equipamento')
        const method = String(data.get('method') ?? 'pix') as Exclude<PaymentMethod, 'boleto'>
        const { data: created, error } = await supabase
          .from('vendas')
          .insert({
            ct_id: profile.ct_id,
            aluno_id: studentId || null,
            descricao: description,
            categoria: category,
            valor: amount,
            forma_pagamento: method,
            data_venda: date,
          })
          .select('id, ct_id, aluno_id, descricao, categoria, valor, forma_pagamento, data_venda, created_at')
          .single()
        if (error) throw error
        setSales((current) => [created, ...current])
        setNotice('Venda registrada.')
      }
      setDialog(null)
    } catch (error) {
      setActionError(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  function openDialog(mode: DialogMode) {
    setActionError(null)
    setDialog(mode)
  }

  const isFeeTab = activeTab !== 'vendas'
  const noRecordsMessage = activeTab === 'vendas'
    ? 'Nenhuma venda registrada neste período.'
    : activeTab === 'alertas'
      ? 'Nenhuma cobrança próxima do vencimento ou em atraso.'
      : activeTab === 'cobrancas'
        ? 'Não há cobranças em aberto.'
        : 'Nenhuma mensalidade registrada neste período.'

  return (
    <main className="admin-page finance-page">
      <header className="finance-header">
        <div>
          <span className="finance-eyebrow">Administração · {profile?.nome ?? 'Centro de treinamento'}</span>
          <h1>Financeiro</h1>
          <p>Acompanhe recebimentos, mensalidades e cobranças do seu CT.</p>
        </div>
        <div className="finance-header-actions">
          <button className="finance-button finance-button-muted" onClick={() => openDialog('fee')} type="button">
            <Plus size={16} /> Nova mensalidade
          </button>
          <button className="finance-button finance-button-primary" onClick={() => openDialog('sale')} type="button">
            <Plus size={16} /> Registrar venda
          </button>
        </div>
      </header>

      {loadError && (
        <div className="finance-alert finance-alert-error" role="alert">
          <AlertCircle size={18} />
          <span>{loadError}</span>
          {!authLoading && profile?.ct_id && (
            <button className="finance-retry" onClick={() => setRefreshKey((key) => key + 1)} type="button">Tentar novamente</button>
          )}
        </div>
      )}
      {actionError && !dialog && <div className="finance-alert finance-alert-error" role="alert"><AlertCircle size={18} /><span>{actionError}</span></div>}
      {notice && <div className="finance-alert finance-alert-success" role="status"><Check size={18} /><span>{notice}</span><button aria-label="Dispensar" onClick={() => setNotice(null)} type="button"><X size={16} /></button></div>}

      <section aria-label="Resumo financeiro do mês" className="finance-overview">
        <article className="finance-metric-card finance-metric-main">
          <div className="finance-metric-heading"><span>Receita recebida</span><span className="finance-metric-icon"><CircleDollarSign size={19} /></span></div>
          <strong>{loading ? '—' : money.format(receivedThisMonth)}</strong>
          <small><span className="finance-positive"><ArrowUpRight size={14} /> Mês atual</span> · mensalidades e vendas</small>
        </article>
        <article className="finance-metric-card">
          <div className="finance-metric-heading"><span>Em aberto</span><span className="finance-metric-icon finance-icon-amber"><CreditCard size={18} /></span></div>
          <strong>{loading ? '—' : money.format(openAmount)}</strong>
          <small>{openFeeCount} {openFeeCount === 1 ? 'cobrança pendente' : 'cobranças pendentes'}</small>
        </article>
        <article className="finance-metric-card">
          <div className="finance-metric-heading"><span>Mensalidades em atraso</span><span className="finance-metric-icon finance-icon-red"><ArrowDownRight size={18} /></span></div>
          <strong>{loading ? '—' : overdueFeeCount}</strong>
          <small>{loading ? 'Carregando dados' : money.format(overdueAmount) + ' em atraso'}</small>
        </article>
      </section>

      <section className="finance-insights">
        <article className="finance-panel finance-trend-panel">
          <header className="finance-panel-heading">
            <div>
              <span className="finance-panel-kicker">Visão geral</span>
              <h2>Tendência de recebimentos</h2>
            </div>
            <div aria-label="Período do gráfico" className="finance-period-switch" role="group">
              {periods.map((option) => (
                <button aria-pressed={period === option} className={period === option ? 'is-selected' : ''} key={option} onClick={() => setPeriod(option)} type="button">
                  {option}
                </button>
              ))}
            </div>
          </header>
          {loading || !today
            ? <div className="finance-loading" role="status">Carregando dados financeiros…</div>
            : <SvgTrendChart chart={overview} period={period} today={today} />}
          <div className="finance-chart-legend"><span /> Valores recebidos</div>
        </article>

        <article className="finance-panel finance-method-panel">
          <header className="finance-panel-heading">
            <div>
              <span className="finance-panel-kicker">Mês atual</span>
              <h2>Formas de pagamento</h2>
            </div>
            <ChevronDown aria-hidden="true" className="finance-heading-chevron" size={16} />
          </header>
          <div className="finance-method-list">
            {(Object.keys(methodLabels) as PaymentMethod[]).map((method) => {
              const total = paymentSummary[method]
              const share = receivedThisMonth > 0 ? Math.min((total / receivedThisMonth) * 100, 100) : 0
              return (
                <div className="finance-method-row" key={method}>
                  <div className="finance-method-copy">
                    <span>{methodLabels[method]}</span>
                    <strong>{loading ? '—' : money.format(total)}</strong>
                  </div>
                  <div aria-label={`${Math.round(share)}%`} className="finance-method-track">
                    <span style={{ width: `${share}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
          <footer className="finance-method-footer"><span>Total recebido</span><strong>{loading ? '—' : money.format(receivedThisMonth)}</strong></footer>
        </article>
      </section>

      <section aria-labelledby="finance-records-title" className="finance-panel finance-records-panel">
        <header className="finance-records-header">
          <div>
            <span className="finance-panel-kicker">Movimentações</span>
            <h2 id="finance-records-title">Registros financeiros</h2>
          </div>
          <div className="finance-table-actions">
            <label className="finance-search">
              <Search aria-hidden="true" size={16} />
              <input aria-label="Buscar registros" onChange={(event) => {
                setPage(0)
                setSearch(event.target.value)
              }} placeholder="Buscar..." value={search} />
            </label>
            <label className="finance-filter">
              <span className="sr-only">Filtrar por status</span>
              <select aria-label="Filtrar por status" onChange={(event) => {
                setPage(0)
                setStatusFilter(event.target.value)
              }} value={statusFilter}>
                <option value="todos">Todos os status</option>
                <option value="pago">Pago</option>
                <option value="pendente">Pendente</option>
                <option value="atrasado">Atrasado</option>
              </select>
              <ChevronDown aria-hidden="true" size={14} />
            </label>
          </div>
        </header>
        <div aria-label="Categorias financeiras" className="finance-tabs" role="tablist">
          {tabs.map((tab) => (
            <button
              aria-selected={activeTab === tab.id}
              className={activeTab === tab.id ? 'is-active' : ''}
              id={`finance-tab-${tab.id}`}
              key={tab.id}
              onClick={() => {
                setActiveTab(tab.id)
                setStatusFilter('todos')
                setPage(0)
              }}
              role="tab"
              type="button"
            >
              {tab.label}
              {tab.id === 'alertas' && overdueFeeCount > 0 && <span className="finance-tab-count">{overdueFeeCount}</span>}
            </button>
          ))}
        </div>
        {loading ? (
          <div className="finance-table-state" role="status">Carregando registros…</div>
        ) : loadError ? (
          <div className="finance-table-state">Os registros não puderam ser carregados.</div>
        ) : filteredRows.length === 0 ? (
          <div className="finance-table-state finance-empty-state">
            <span className="finance-empty-icon"><CircleDollarSign size={20} /></span>
            <strong>{search || statusFilter !== 'todos' ? 'Nenhum resultado encontrado.' : noRecordsMessage}</strong>
            {!search && statusFilter === 'todos' && activeTab === 'mensalidades' && (
              <button className="finance-link-button" onClick={() => openDialog('fee')} type="button">Lançar uma mensalidade</button>
            )}
          </div>
        ) : (
          <div className="finance-table-scroll">
            <table className="finance-table">
              <thead>
                <tr>
                  {isFeeTab ? (
                    <>
                      <th>Aluno</th><th>Modalidade</th><th>Plano</th><th>Forma de pagamento</th>
                      <th>Vencimento / pagamento</th><th>Status</th><th className="finance-amount-col">Valor</th>
                      {activeTab !== 'alertas' && <th aria-label="Ações" />}
                    </>
                  ) : (
                    <>
                      <th>Descrição / aluno</th><th>Categoria</th><th>Data</th><th>Forma de pagamento</th>
                      <th>Status</th><th className="finance-amount-col">Valor</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {pageRows.map((row) => {
                  if ('data_vencimento' in row) {
                    const status = feeStatus(row, today)
                    return (
                      <tr key={row.id}>
                        <td>
                          <strong>{studentsById.get(row.aluno_id) ?? 'Aluno não encontrado'}</strong>
                          <small>Mensalidade</small>
                        </td>
                        <td>{studentsByIdRecord.get(row.aluno_id)?.modalidade ?? '—'}</td>
                        <td>{studentsByIdRecord.get(row.aluno_id)?.plano_nome ?? '—'}</td>
                        <td>{methodName(row.forma_pagamento)}</td>
                        <td><span>{dateLabel(row.data_vencimento)}</span>{row.data_pagamento && <small>Pago em {dateLabel(row.data_pagamento)}</small>}</td>
                        <td><span className={`finance-status finance-status-${status}`}>{status === 'pago' ? 'Pago' : status === 'atrasado' ? 'Atrasado' : 'Pendente'}</span></td>
                        <td className="finance-amount-col">{money.format(row.valor)}</td>
                        {activeTab !== 'alertas' && (
                          <td className="finance-row-actions">
                            {status !== 'pago' && (
                              <button
                                aria-label={`Marcar mensalidade de ${studentsById.get(row.aluno_id) ?? 'aluno'} como paga`}
                                className="finance-settle-button"
                                disabled={settlingId === row.id}
                                onClick={() => void settleFee(row)}
                                type="button"
                              >
                                <Check size={14} /> {settlingId === row.id ? 'Salvando…' : 'Dar baixa'}
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  }
                  return (
                    <tr key={row.id}>
                      <td><strong>{row.descricao}</strong><small>{row.aluno_id ? studentsById.get(row.aluno_id) ?? 'Aluno não encontrado' : 'Venda sem aluno vinculado'}</small></td>
                      <td>{row.categoria}</td>
                      <td>{dateLabel(row.data_venda)}</td>
                      <td>{methodName(row.forma_pagamento)}</td>
                      <td><span className="finance-status finance-status-pago">Pago</span></td>
                      <td className="finance-amount-col">{money.format(row.valor)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && !loadError && filteredRows.length > 0 && (
          <footer className="finance-table-footer">
            <span>
              Exibindo {currentPage * pageSize + 1}–{Math.min((currentPage + 1) * pageSize, filteredRows.length)} de {filteredRows.length} registros
            </span>
            <button className="finance-link-button" disabled={currentPage === 0} onClick={() => setPage((current) => current - 1)} type="button">
              Anterior
            </button>
            <span>Página {currentPage + 1} de {pageCount}</span>
            <button className="finance-link-button" disabled={currentPage + 1 >= pageCount} onClick={() => setPage((current) => current + 1)} type="button">
              Próxima
            </button>
            <span>Dados atualizados agora</span>
          </footer>
        )}
      </section>
      {dialog && (
        <FinanceDialog
          busy={saving}
          error={actionError}
          mode={dialog}
          onClose={() => {
            setDialog(null)
            setActionError(null)
          }}
          onSubmit={(event) => void saveEntry(event)}
          students={students}
        />
      )}
    </main>
  )
}
