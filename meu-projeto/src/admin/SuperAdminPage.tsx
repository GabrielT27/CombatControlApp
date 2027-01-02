import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { LogOut, Search, X } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import './SuperAdminPage.css'

type PlatformCt = Database['public']['Functions']['get_platform_ct_overview']['Returns'][number]
type Plan = PlatformCt['plano']
type SubscriptionStatus = PlatformCt['status_assinatura']

type SubscriptionDraft = {
  plano: Plan
  status_assinatura: SubscriptionStatus
  plano_valido_ate: string
}

const planConfiguration: Record<Plan, {
  price: number
  students: string
  professors: string
  photoAttendance: boolean
  faceTotem: boolean
  landingPage: boolean
}> = {
  starter: {
    price: 99.9,
    students: '50',
    professors: '1',
    photoAttendance: false,
    faceTotem: false,
    landingPage: false,
  },
  pro: {
    price: 199.9,
    students: '150',
    professors: '3',
    photoAttendance: true,
    faceTotem: false,
    landingPage: true,
  },
  master: {
    price: 299.9,
    students: 'Ilimitado',
    professors: 'Ilimitado',
    photoAttendance: true,
    faceTotem: true,
    landingPage: true,
  },
}

const statusNames: Record<SubscriptionStatus, string> = {
  trial: 'Trial',
  ativo: 'Ativo',
  suspenso: 'Suspenso',
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function formatDate(value: string | null) {
  if (!value) return 'Sem data definida'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Data inválida' : date.toLocaleDateString('pt-BR')
}

function toLocalDateTimeInput(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return localDate.toISOString().slice(0, 16)
}

function planLimit(value: number | null) {
  return value === null ? 'Ilimitado' : String(value)
}

export function SuperAdminPage() {
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const [cts, setCts] = useState<PlatformCt[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [planFilter, setPlanFilter] = useState<Plan | 'todos'>('todos')
  const [statusFilter, setStatusFilter] = useState<SubscriptionStatus | 'todos'>('todos')
  const [refreshKey, setRefreshKey] = useState(0)
  const [selectedCt, setSelectedCt] = useState<PlatformCt | null>(null)
  const [draft, setDraft] = useState<SubscriptionDraft | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const modalRef = useRef<HTMLElement | null>(null)
  const savingRef = useRef(saving)
  savingRef.current = saving

  useEffect(() => {
    let active = true
    async function loadCts() {
      setLoading(true)
      setLoadError(null)
      const { data, error } = await fetchAllPages((from, to) => supabase
        .rpc('get_platform_ct_overview')
        .order('nome', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to))
      if (!active) return
      if (error) setLoadError(getErrorMessage(error))
      else setCts(data)
      setLoading(false)
    }
    void loadCts().catch((error: unknown) => {
      if (active) {
        setLoadError(getErrorMessage(error))
        setLoading(false)
      }
    })
    return () => { active = false }
  }, [refreshKey])

  const metrics = useMemo(() => ({
    total: cts.length,
    active: cts.filter((ct) => ct.status_assinatura === 'ativo').length,
    trial: cts.filter((ct) => ct.status_assinatura === 'trial').length,
    suspended: cts.filter((ct) => ct.status_assinatura === 'suspenso').length,
    mrr: cts.reduce((total, ct) => (
      total + (ct.status_assinatura === 'ativo' ? planConfiguration[ct.plano].price : 0)
    ), 0),
  }), [cts])

  const visibleCts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR')
    return cts.filter((ct) => (
      (!query || ct.nome.toLocaleLowerCase('pt-BR').includes(query))
      && (planFilter === 'todos' || ct.plano === planFilter)
      && (statusFilter === 'todos' || ct.status_assinatura === statusFilter)
    ))
  }, [cts, planFilter, search, statusFilter])

  useEffect(() => {
    if (!selectedCt || !modalRef.current) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const modal = modalRef.current
    const focusableElements = () => Array.from(
      modal.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), [href], [tabindex]:not([tabindex="-1"])',
      ),
    )
    focusableElements()[0]?.focus()
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !savingRef.current) {
        setSelectedCt(null)
        setDraft(null)
        setSaveError(null)
        return
      }
      if (event.key === 'Tab') {
        const elements = focusableElements()
        const first = elements[0]
        const last = elements[elements.length - 1]
        if (!first || !last) return
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault()
          last.focus()
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previousFocus?.focus()
    }
  }, [selectedCt?.id])

  function openEditor(ct: PlatformCt) {
    setSelectedCt(ct)
    setDraft({
      plano: ct.plano,
      status_assinatura: ct.status_assinatura,
      plano_valido_ate: toLocalDateTimeInput(ct.plano_valido_ate),
    })
    setSaveError(null)
  }

  function closeEditor() {
    if (saving) return
    setSelectedCt(null)
    setDraft(null)
    setSaveError(null)
  }

  async function saveSubscription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedCt || !draft) return
    setSaving(true)
    setSaveError(null)
    setNotice(null)
    try {
      const { error } = await supabase.rpc('update_ct_subscription', {
        p_ct_id: selectedCt.id,
        p_plano: draft.plano,
        p_status_assinatura: draft.status_assinatura,
        p_plano_valido_ate: draft.plano_valido_ate
          ? new Date(draft.plano_valido_ate).toISOString()
          : null,
      })
      if (error) throw error
      setNotice(`Assinatura de ${selectedCt.nome} atualizada.`)
      setSelectedCt(null)
      setDraft(null)
      setRefreshKey((key) => key + 1)
    } catch (error) {
      setSaveError(getErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  async function handleSignOut() {
    try {
      await signOut()
      navigate('/login', { replace: true })
    } catch (error) {
      setLoadError(getErrorMessage(error))
    }
  }

  return (
    <main className="super-admin-page">
      <header className="super-admin-header">
        <div>
          <p className="super-admin-kicker">CONTROLCOMBAT · ADMINISTRAÇÃO DA PLATAFORMA</p>
          <h1>Painel do Dono do SaaS</h1>
          <p>Assinaturas, limites e situação dos centros de treinamento.</p>
        </div>
        <button aria-label="Sair da conta de administrador da plataforma" onClick={() => void handleSignOut()} type="button">
          <LogOut aria-hidden="true" size={17} /> Sair
        </button>
      </header>

      {notice && <p className="super-admin-notice" role="status">{notice}</p>}
      {loadError && (
        <div className="super-admin-error" role="alert">
          <p>{loadError}</p>
          <button onClick={() => setRefreshKey((key) => key + 1)} type="button">Tentar novamente</button>
        </div>
      )}

      <section aria-label="Resumo das assinaturas" className="super-admin-metrics">
        <article><span>Total de CTs</span><strong>{loading || loadError ? '—' : metrics.total}</strong></article>
        <article><span>CTs ativos</span><strong>{loading || loadError ? '—' : metrics.active}</strong></article>
        <article><span>Em trial</span><strong>{loading || loadError ? '—' : metrics.trial}</strong></article>
        <article><span>Suspensos</span><strong>{loading || loadError ? '—' : metrics.suspended}</strong></article>
        <article className="super-admin-mrr"><span>MRR estimado</span><strong>{loading || loadError ? '—' : formatCurrency(metrics.mrr)}</strong></article>
      </section>

      <section aria-labelledby="platform-cts-title" className="super-admin-list">
        <header className="super-admin-list-heading">
          <div>
            <p className="super-admin-kicker">CARTEIRA DA PLATAFORMA</p>
            <h2 id="platform-cts-title">Centros de treinamento</h2>
          </div>
          <span>{visibleCts.length} de {cts.length} CTs</span>
        </header>
        <div className="super-admin-filters">
          <label className="super-admin-search">
            <Search aria-hidden="true" size={17} />
            <span className="sr-only">Buscar CT pelo nome</span>
            <input onChange={(event) => setSearch(event.target.value)} placeholder="Buscar CT pelo nome" value={search} />
          </label>
          <label>
            <span className="sr-only">Filtrar por plano</span>
            <select onChange={(event) => setPlanFilter(event.target.value as Plan | 'todos')} value={planFilter}>
              <option value="todos">Todos os planos</option>
              <option value="starter">Starter</option>
              <option value="pro">Pro</option>
              <option value="master">Master</option>
            </select>
          </label>
          <label>
            <span className="sr-only">Filtrar por status</span>
            <select
              onChange={(event) => setStatusFilter(event.target.value as SubscriptionStatus | 'todos')}
              value={statusFilter}
            >
              <option value="todos">Todos os status</option>
              <option value="trial">Trial</option>
              <option value="ativo">Ativo</option>
              <option value="suspenso">Suspenso</option>
            </select>
          </label>
        </div>

        {loading ? (
          <p className="super-admin-empty" role="status">Carregando CTs…</p>
        ) : visibleCts.length === 0 ? (
          <p className="super-admin-empty">Nenhum CT corresponde aos filtros.</p>
        ) : (
          <div className="super-admin-table-wrap">
            <table className="super-admin-table">
              <thead>
                <tr>
                  <th scope="col">Centro de treinamento</th>
                  <th scope="col">Plano</th>
                  <th scope="col">Assinatura</th>
                  <th scope="col">Alunos ativos</th>
                  <th scope="col">Professores</th>
                  <th scope="col">Validade</th>
                  <th scope="col"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleCts.map((ct) => (
                  <tr key={ct.id}>
                    <td><strong>{ct.nome}</strong></td>
                    <td><span className="super-admin-plan">{ct.plano}</span></td>
                    <td><span className={`super-admin-status status-${ct.status_assinatura}`}>{statusNames[ct.status_assinatura]}</span></td>
                    <td>{ct.alunos_ativos} / {planLimit(ct.limite_alunos)}</td>
                    <td>{ct.professores} / {planLimit(ct.limite_professores)}</td>
                    <td>{formatDate(ct.plano_valido_ate)}</td>
                    <td>
                      <button
                        aria-label={`Gerenciar assinatura de ${ct.nome}`}
                        className="super-admin-manage"
                        onClick={() => openEditor(ct)}
                        type="button"
                      >
                        Gerenciar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedCt && draft && (
        <div className="super-admin-modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) closeEditor()
        }}>
          <section
            aria-labelledby="subscription-editor-title"
            aria-modal="true"
            className="super-admin-modal"
            ref={modalRef}
            role="dialog"
          >
            <header>
              <div>
                <p className="super-admin-kicker">GERENCIAR ASSINATURA</p>
                <h2 id="subscription-editor-title">{selectedCt.nome}</h2>
              </div>
              <button aria-label="Fechar gestão da assinatura" disabled={saving} onClick={closeEditor} type="button">
                <X aria-hidden="true" size={19} />
              </button>
            </header>
            <form onSubmit={(event) => void saveSubscription(event)}>
              <label>
                Plano
                <select
                  onChange={(event) => setDraft({ ...draft, plano: event.target.value as Plan })}
                  value={draft.plano}
                >
                  <option value="starter">Starter</option>
                  <option value="pro">Pro</option>
                  <option value="master">Master</option>
                </select>
              </label>
              <label>
                Status da assinatura
                <select
                  onChange={(event) => setDraft({ ...draft, status_assinatura: event.target.value as SubscriptionStatus })}
                  value={draft.status_assinatura}
                >
                  <option value="trial">Trial</option>
                  <option value="ativo">Ativo</option>
                  <option value="suspenso">Suspenso</option>
                </select>
              </label>
              <label>
                Válido até
                <input
                  aria-label="Data e hora de validade do plano"
                  onChange={(event) => setDraft({ ...draft, plano_valido_ate: event.target.value })}
                  type="datetime-local"
                  value={draft.plano_valido_ate}
                />
              </label>
              <section aria-label="Recursos aplicados ao plano" className="super-admin-plan-preview">
                <h3>Configuração aplicada ao salvar</h3>
                <p>{formatCurrency(planConfiguration[draft.plano].price)} / mês</p>
                <ul>
                  <li>{planConfiguration[draft.plano].students} alunos</li>
                  <li>{planConfiguration[draft.plano].professors} professores</li>
                  <li>Chamada por foto: {planConfiguration[draft.plano].photoAttendance ? 'Sim' : 'Não'}</li>
                  <li>Totem facial: {planConfiguration[draft.plano].faceTotem ? 'Sim' : 'Não'}</li>
                  <li>Landing page: {planConfiguration[draft.plano].landingPage ? 'Sim' : 'Não'}</li>
                </ul>
              </section>
              {saveError && <p className="super-admin-error" role="alert">{saveError}</p>}
              <footer>
                <button className="super-admin-cancel" disabled={saving} onClick={closeEditor} type="button">
                  Cancelar
                </button>
                <button className="super-admin-save" disabled={saving} type="submit">
                  {saving ? 'Salvando…' : 'Salvar Alterações'}
                </button>
              </footer>
            </form>
          </section>
        </div>
      )}
    </main>
  )
}
