import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Check,
  ClipboardCheck,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
  X,
} from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import type { Database, Json } from '../lib/database.types'
import { FaceCapture } from './FaceCapture'
import './AdminStudents.css'

type Student = Pick<
  Database['public']['Tables']['alunos']['Row'],
  | 'id'
  | 'ct_id'
  | 'user_id'
  | 'nome'
  | 'telefone'
  | 'data_nascimento'
  | 'categoria_idade'
  | 'modalidade'
  | 'graduacao_atual'
  | 'graus_atuais'
  | 'data_ultima_graduacao'
  | 'plano_nome'
  | 'frequencia_semanal_meta'
  | 'status'
  | 'termo_aptidao_fisica'
  | 'consentimento_biometria'
  | 'consentimento_biometria_em'
  | 'consentimento_imagem'
  | 'created_at'
>
type Attendance = Database['public']['Tables']['presencas']['Row']
type Fee = Database['public']['Tables']['mensalidades']['Row']
type Graduation = Database['public']['Tables']['graduacoes']['Row']
type Sale = Database['public']['Tables']['vendas']['Row']
type CT = Pick<
  Database['public']['Tables']['cts']['Row'],
  'modalidades_ativas' | 'regras_graduacao' | 'tem_chamada_foto' | 'tem_totem_facial'
>
type StudentStatus = Student['status']

type StudentForm = {
  nome: string
  telefone: string
  data_nascimento: string
  categoria_idade: Student['categoria_idade']
  modalidade: string
  graduacao_atual: string
  graus_atuais: string
  data_ultima_graduacao: string
  plano_nome: string
  frequencia_semanal_meta: string
  status: StudentStatus
}

const emptyForm: StudentForm = {
  nome: '',
  telefone: '',
  data_nascimento: '',
  categoria_idade: 'adulto',
  modalidade: '',
  graduacao_atual: '',
  graus_atuais: '0',
  data_ultima_graduacao: '',
  plano_nome: '',
  frequencia_semanal_meta: '3',
  status: 'ativo',
}

function statusLabel(status: StudentStatus) {
  return status === 'ativo' ? 'Ativo' : status === 'trancado' ? 'Trancado' : 'Inativo'
}

function formatDate(value: string | null, options?: Intl.DateTimeFormatOptions) {
  if (!value) return '—'
  const date = value.length === 10
    ? new Date(`${value}T12:00:00`)
    : new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('pt-BR', options)
}

function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value)
}

function getMonday(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  monday.setHours(0, 0, 0, 0)
  return monday
}

function attendanceDate(value: string) {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return Number.isNaN(date.getTime()) ? null : date
}

function getWeeklyStreak(attendance: Attendance[], weeklyGoal: number, now: Date) {
  if (weeklyGoal < 1) return 0
  const counts = new Map<string, number>()
  for (const item of attendance) {
    const date = attendanceDate(item.data)
    if (!date) continue
    const monday = getMonday(date)
    const key = monday.toISOString().slice(0, 10)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }

  let week = getMonday(now)
  const keyForWeek = (date: Date) => date.toISOString().slice(0, 10)
  if ((counts.get(keyForWeek(week)) ?? 0) < weeklyGoal) week.setDate(week.getDate() - 7)
  let streak = 0
  for (let index = 0; index < 260 && (counts.get(keyForWeek(week)) ?? 0) >= weeklyGoal; index += 1) {
    streak += 1
    week.setDate(week.getDate() - 7)
  }
  return streak
}

function configuredRanks(rules: Json, modality: string) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return []
  const configuration = (rules as Record<string, Json>)[modality]
  const ranks = Array.isArray(configuration)
    ? configuration
    : configuration && typeof configuration === 'object' && !Array.isArray(configuration)
      ? (configuration as Record<string, Json>).faixas
      : null
  return Array.isArray(ranks)
    ? ranks.filter((rank): rank is string => typeof rank === 'string')
    : []
}

function buildForm(student?: Student): StudentForm {
  if (!student) return emptyForm
  return {
    nome: student.nome,
    telefone: student.telefone ?? '',
    data_nascimento: student.data_nascimento ?? '',
    categoria_idade: student.categoria_idade,
    modalidade: student.modalidade,
    graduacao_atual: student.graduacao_atual,
    graus_atuais: String(student.graus_atuais),
    data_ultima_graduacao: student.data_ultima_graduacao ?? '',
    plano_nome: student.plano_nome ?? '',
    frequencia_semanal_meta: String(student.frequencia_semanal_meta),
    status: student.status,
  }
}

function StudentEditor({
  student,
  modalities,
  facialFeatureEnabled,
  onClose,
  onSaved,
}: {
  student: Student | null
  modalities: string[]
  facialFeatureEnabled: boolean
  onClose: () => void
  onSaved: () => void
}) {
  const { profile } = useAuth()
  const [form, setForm] = useState<StudentForm>(() => buildForm(student ?? undefined))
  const [biometricConsent, setBiometricConsent] = useState(student?.consentimento_biometria ?? false)
  const [imageConsent, setImageConsent] = useState(student?.consentimento_imagem ?? false)
  const [aptitudeConsent, setAptitudeConsent] = useState(student?.termo_aptidao_fisica ?? false)
  const [faceVector, setFaceVector] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function update<K extends keyof StudentForm>(key: K, value: StudentForm[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    const name = form.nome.trim()
    const modality = form.modalidade.trim()
    const rank = form.graduacao_atual.trim()
    const grades = Number(form.graus_atuais)
    const weeklyGoal = Number(form.frequencia_semanal_meta)
    const today = new Date().toISOString().slice(0, 10)

    if (!profile?.ct_id) {
      setError('O perfil não está associado a um CT.')
      return
    }
    if (!name || !modality || !rank) {
      setError('Preencha nome, modalidade e graduação atual.')
      return
    }
    if (!Number.isInteger(grades) || grades < 0 || grades > 4) {
      setError('Informe um número inteiro de graus entre 0 e 4.')
      return
    }
    if (!Number.isInteger(weeklyGoal) || weeklyGoal < 1 || weeklyGoal > 14) {
      setError('A meta semanal deve ser um número inteiro entre 1 e 14.')
      return
    }
    if (form.status === 'ativo' && !aptitudeConsent) {
      setError('Registre a declaração de aptidão física antes de manter o aluno ativo.')
      return
    }
    if (form.data_nascimento && form.data_nascimento > today) {
      setError('A data de nascimento não pode estar no futuro.')
      return
    }
    if (form.data_ultima_graduacao && form.data_ultima_graduacao > today) {
      setError('A data da última graduação não pode estar no futuro.')
      return
    }
    if (biometricConsent && !student?.consentimento_biometria && !faceVector) {
      setError('Capture o vetor facial após registrar o consentimento biométrico.')
      return
    }

    setSaving(true)
    try {
      const values = {
        nome: name,
        telefone: form.telefone.trim() || null,
        data_nascimento: form.data_nascimento || null,
        categoria_idade: form.categoria_idade,
        modalidade: modality,
        graduacao_atual: rank,
        graus_atuais: grades,
        data_ultima_graduacao: form.data_ultima_graduacao || null,
        plano_nome: form.plano_nome.trim() || null,
        frequencia_semanal_meta: weeklyGoal,
        status: form.status,
        consentimento_biometria: biometricConsent,
        consentimento_biometria_em: biometricConsent
          ? student?.consentimento_biometria_em ?? new Date().toISOString()
          : null,
        consentimento_imagem: imageConsent,
        termo_aptidao_fisica: aptitudeConsent,
      }

      const biometricValues = faceVector
        ? { face_embedding: faceVector }
        : biometricConsent
          ? {}
          : { face_embedding: null }
      const payload = { ...values, ...biometricValues }
      const result = student
        ? await supabase
          .from('alunos')
          .update(payload)
          .eq('ct_id', profile.ct_id)
          .eq('id', student.id)
        : await supabase
          .from('alunos')
          .insert({ ...payload, ct_id: profile.ct_id })
      if (result.error) throw result.error
      onSaved()
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="students-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !saving) onClose()
    }}>
      <section aria-labelledby="student-editor-title" aria-modal="true" className="students-modal" role="dialog">
        <header className="students-modal-header">
          <div>
            <p className="eyebrow">Cadastro do CT</p>
            <h2 id="student-editor-title">{student ? 'Editar aluno' : 'Novo aluno'}</h2>
          </div>
          <button aria-label="Fechar" className="students-icon-button" disabled={saving} onClick={onClose} type="button">
            <X size={18} />
          </button>
        </header>
        <form className="students-form" noValidate onSubmit={(event) => void submit(event)}>
          <label className="students-field">
            <span>Nome *</span>
            <input autoComplete="name" autoFocus maxLength={120} onChange={(event) => update('nome', event.target.value)} required value={form.nome} />
          </label>
          <div className="students-form-grid">
            <label className="students-field">
              <span>Telefone</span>
              <input autoComplete="tel" maxLength={30} onChange={(event) => update('telefone', event.target.value)} value={form.telefone} />
            </label>
            <label className="students-field">
              <span>Data de nascimento</span>
              <input onChange={(event) => update('data_nascimento', event.target.value)} type="date" value={form.data_nascimento} />
            </label>
          </div>
          <div className="students-form-grid">
            <label className="students-field">
              <span>Categoria *</span>
              <select onChange={(event) => update('categoria_idade', event.target.value as StudentForm['categoria_idade'])} value={form.categoria_idade}>
                <option value="adulto">Adulto</option>
                <option value="infantil">Infantil</option>
              </select>
            </label>
            <label className="students-field">
              <span>Modalidade *</span>
              <input list="student-modalities" maxLength={80} onChange={(event) => update('modalidade', event.target.value)} required value={form.modalidade} />
              <datalist id="student-modalities">{modalities.map((modality) => <option key={modality} value={modality} />)}</datalist>
            </label>
          </div>
          <div className="students-form-grid">
            <label className="students-field">
              <span>Graduação atual *</span>
              <input maxLength={80} onChange={(event) => update('graduacao_atual', event.target.value)} required value={form.graduacao_atual} />
            </label>
            <label className="students-field">
              <span>Graus (0–4) *</span>
              <input max="4" min="0" onChange={(event) => update('graus_atuais', event.target.value)} required type="number" value={form.graus_atuais} />
            </label>
          </div>
          <div className="students-form-grid">
            <label className="students-field">
              <span>Última graduação</span>
              <input onChange={(event) => update('data_ultima_graduacao', event.target.value)} type="date" value={form.data_ultima_graduacao} />
            </label>
            <label className="students-field">
              <span>Meta semanal *</span>
              <input max="14" min="1" onChange={(event) => update('frequencia_semanal_meta', event.target.value)} required type="number" value={form.frequencia_semanal_meta} />
            </label>
          </div>
          <div className="students-form-grid">
            <label className="students-field">
              <span>Plano</span>
              <input maxLength={80} onChange={(event) => update('plano_nome', event.target.value)} value={form.plano_nome} />
            </label>
            <label className="students-field">
              <span>Status *</span>
              <select onChange={(event) => update('status', event.target.value as StudentStatus)} value={form.status}>
                <option value="ativo">Ativo</option>
                <option value="inativo">Inativo</option>
                <option value="trancado">Trancado</option>
              </select>
            </label>
          </div>
          <section className="student-biometric-section">
            <label className="student-biometric-consent">
              <input
                checked={aptitudeConsent}
                onChange={(event) => setAptitudeConsent(event.target.checked)}
                type="checkbox"
              />
              <span>
                <strong>Declaração de aptidão física</strong>
                <small>
                  O aluno (ou responsável legal) declara aptidão para atividade física intensa ou buscar avaliação profissional
                  quando necessário. Esta declaração não substitui avaliação médica.
                </small>
              </span>
            </label>
          </section>
          <section className="student-biometric-section">
            <label className="student-biometric-consent">
              <input checked={imageConsent} onChange={(event) => setImageConsent(event.target.checked)} type="checkbox" />
              <span>
                <strong>Consentimento para uso de imagem</strong>
                <small>Opcional. Autoriza fotos coletivas e comunicados com imagem conforme a finalidade informada. Confirme a autorização do aluno ou responsável.</small>
              </span>
            </label>
          </section>
          <section className="student-biometric-section">
            {facialFeatureEnabled ? (
              <>
                <label className="student-biometric-consent">
                  <input
                    checked={biometricConsent}
                    onChange={(event) => {
                      setBiometricConsent(event.target.checked)
                      if (!event.target.checked) setFaceVector(null)
                    }}
                    type="checkbox"
                  />
                  <span>
                    <strong>Consentimento para reconhecimento facial</strong>
                    <small>
                      Opcional e específico. O vídeo é processado localmente; o vetor facial de 128 valores
                      poderá ser salvo no Supabase para registro de presença. A autorização pode ser revogada.
                    </small>
                  </span>
                </label>
                {biometricConsent && (
                  <>
                    <p className="student-biometric-note">
                      Confirme que o aluno (ou responsável) autorizou o uso biométrico. É possível revogar o consentimento aqui.
                    </p>
                    <FaceCapture onCaptured={setFaceVector} />
                  </>
                )}
              </>
            ) : (
              <p className="student-biometric-note" role="status">
                Reconhecimento facial indisponível: o plano atual do CT não inclui chamada por foto nem Totem Facial.
              </p>
            )}
          </section>
          {error && <p className="students-error" role="alert">{error}</p>}
          <footer className="students-modal-actions">
            <button className="students-secondary-button" disabled={saving} onClick={onClose} type="button">Cancelar</button>
            <button className="primary-button" disabled={saving} type="submit">
              {saving ? 'Salvando…' : student ? 'Salvar alterações' : 'Cadastrar aluno'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}

export function AdminStudentsPage() {
  const { profile } = useAuth()
  const [students, setStudents] = useState<Student[]>([])
  const [modalities, setModalities] = useState<string[]>([])
  const [facialFeatureEnabled, setFacialFeatureEnabled] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<'todos' | StudentStatus>('todos')
  const [editorStudent, setEditorStudent] = useState<Student | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    async function load() {
      if (!profile?.ct_id) {
        setError('O perfil não está associado a um CT.')
        setStudents([])
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      try {
        const [studentResult, ctResult] = await Promise.all([
          fetchAllPages((from, to) => supabase.from('alunos')
            .select('id, ct_id, user_id, nome, telefone, data_nascimento, categoria_idade, modalidade, graduacao_atual, graus_atuais, data_ultima_graduacao, plano_nome, frequencia_semanal_meta, status, termo_aptidao_fisica, consentimento_biometria, consentimento_biometria_em, consentimento_imagem, created_at')
            .eq('ct_id', profile.ct_id)
            .order('nome', { ascending: true }).order('id', { ascending: true })
            .range(from, to)),
          supabase.from('cts')
            .select('modalidades_ativas, tem_chamada_foto, tem_totem_facial')
            .eq('id', profile.ct_id)
            .maybeSingle(),
        ])
        if (studentResult.error) throw studentResult.error
        if (ctResult.error) throw ctResult.error
        if (active) {
          setStudents(studentResult.data)
          setModalities(ctResult.data?.modalidades_ativas ?? [])
          setFacialFeatureEnabled(Boolean(
            ctResult.data?.tem_chamada_foto || ctResult.data?.tem_totem_facial,
          ))
        }
      } catch (loadError) {
        if (active) setError(getErrorMessage(loadError))
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [profile?.ct_id, refreshKey])

  const visibleStudents = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR')
    return students.filter((student) => {
      const matchesStatus = statusFilter === 'todos' || student.status === statusFilter
      const matchesSearch = !query || [
        student.nome,
        student.modalidade,
        student.plano_nome ?? '',
      ].some((value) => value.toLocaleLowerCase('pt-BR').includes(query))
      return matchesStatus && matchesSearch
    })
  }, [search, statusFilter, students])

  function saved() {
    setEditorStudent(undefined)
    setRefreshKey((key) => key + 1)
  }

  return (
    <main className="admin-page admin-students-page">
      <header className="admin-page-header students-page-header">
        <div>
          <p className="eyebrow">Equipe do CT</p>
          <h1>Alunos</h1>
          <p className="students-header-note">Cadastro, frequência semanal e plano de treino.</p>
        </div>
        <button className="primary-button students-add-button" onClick={() => setEditorStudent(null)} type="button">
          <Plus aria-hidden="true" size={16} /> Novo aluno
        </button>
      </header>
      <section aria-label="Lista de alunos" className="admin-card students-roster-card">
        <div className="students-roster-toolbar">
          <label className="students-search">
            <Search aria-hidden="true" size={16} />
            <span className="visually-hidden">Buscar aluno</span>
            <input onChange={(event) => setSearch(event.target.value)} placeholder="Buscar por nome, modalidade ou plano" value={search} />
          </label>
          <label className="students-filter">
            <span className="visually-hidden">Filtrar por status</span>
            <select onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} value={statusFilter}>
              <option value="todos">Todos os status</option>
              <option value="ativo">Ativos</option>
              <option value="inativo">Inativos</option>
              <option value="trancado">Trancados</option>
            </select>
          </label>
        </div>
        {error ? (
          <div className="students-state students-error-state" role="alert">
            <p>{error}</p>
            <button className="students-secondary-button" onClick={() => setRefreshKey((key) => key + 1)} type="button">
              <RefreshCw size={14} /> Tentar novamente
            </button>
          </div>
        ) : loading ? (
          <p className="students-state" role="status">Carregando alunos…</p>
        ) : students.length === 0 ? (
          <div className="students-state">
            <p>Nenhum aluno cadastrado neste CT.</p>
            <button className="students-secondary-button" onClick={() => setEditorStudent(null)} type="button"><Plus size={14} /> Cadastrar aluno</button>
          </div>
        ) : visibleStudents.length === 0 ? (
          <p className="students-state">Nenhum aluno corresponde à busca e ao status selecionados.</p>
        ) : (
          <div className="students-table-wrap">
            <table className="students-table">
              <thead>
                <tr><th>Aluno</th><th>Status</th><th>Plano</th><th>Meta semanal</th><th aria-label="Ações" /></tr>
              </thead>
              <tbody>
                {visibleStudents.map((student) => (
                  <tr key={student.id}>
                    <td>
                      <Link className="students-name-link" to={`/admin/alunos/${student.id}`}>{student.nome}</Link>
                      <span className="students-cell-subtitle">{student.modalidade} · {student.graduacao_atual}</span>
                    </td>
                    <td><span className={`students-status students-status-${student.status}`}>{statusLabel(student.status)}</span></td>
                    <td>{student.plano_nome || '—'}</td>
                    <td>{student.frequencia_semanal_meta} treinos/semana</td>
                    <td>
                      <button aria-label={`Editar ${student.nome}`} className="students-icon-button" onClick={() => setEditorStudent(student)} type="button">
                        <Pencil size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {editorStudent !== undefined && (
        <StudentEditor
          key={editorStudent?.id ?? 'new'}
          facialFeatureEnabled={facialFeatureEnabled}
          modalities={modalities}
          onClose={() => setEditorStudent(undefined)}
          onSaved={saved}
          student={editorStudent}
        />
      )}
    </main>
  )
}

export function AdminStudentRecordPage() {
  const { id } = useParams<{ id: string }>()
  const { profile } = useAuth()
  const isOwner = profile?.role === 'dono'
  const [student, setStudent] = useState<Student | null>(null)
  const [attendance, setAttendance] = useState<Attendance[]>([])
  const [attendanceCount, setAttendanceCount] = useState(0)
  const [fees, setFees] = useState<Fee[]>([])
  const [graduations, setGraduations] = useState<Graduation[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  const [ct, setCt] = useState<CT | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [editing, setEditing] = useState(false)
  const [now, setNow] = useState<Date | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      if (!profile?.ct_id || !id) {
        setError(!profile?.ct_id ? 'O perfil não está associado a um CT.' : 'Identificador de aluno ausente.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      try {
        const [studentResult, ctResult] = await Promise.all([
          supabase.from('alunos')
            .select('id, ct_id, user_id, nome, telefone, data_nascimento, categoria_idade, modalidade, graduacao_atual, graus_atuais, data_ultima_graduacao, plano_nome, frequencia_semanal_meta, status, termo_aptidao_fisica, consentimento_biometria, consentimento_biometria_em, consentimento_imagem, created_at')
            .eq('ct_id', profile.ct_id)
            .eq('id', id)
            .maybeSingle(),
          supabase.from('cts')
            .select('modalidades_ativas, regras_graduacao, tem_chamada_foto, tem_totem_facial')
            .eq('id', profile.ct_id)
            .maybeSingle(),
        ])
        if (studentResult.error) throw studentResult.error
        if (ctResult.error) throw ctResult.error
        if (!studentResult.data) throw new Error('Aluno não encontrado neste CT.')
        const studentId = studentResult.data.id
        const [attendanceResult, attendanceCountResult, feesResult, graduationsResult, salesResult] = await Promise.all([
          fetchAllPages((from, to) => supabase.from('presencas')
            .select('*')
            .eq('ct_id', profile.ct_id)
            .eq('aluno_id', studentId)
            .order('data', { ascending: false }).order('id', { ascending: true })
            .range(from, to)),
          supabase.from('presencas').select('id', { count: 'exact', head: true })
            .eq('ct_id', profile.ct_id).eq('aluno_id', studentId),
          isOwner
            ? fetchAllPages((from, to) => supabase.from('mensalidades')
              .select('*')
              .eq('ct_id', profile.ct_id)
              .eq('aluno_id', studentId)
              .order('data_vencimento', { ascending: false }).order('id', { ascending: true })
              .range(from, to))
            : Promise.resolve({ data: [] as Fee[], error: null }),
          fetchAllPages((from, to) => supabase.from('graduacoes')
            .select('*')
            .eq('ct_id', profile.ct_id)
            .eq('aluno_id', studentId)
            .order('data_conquista', { ascending: false }).order('id', { ascending: true })
            .range(from, to)),
          isOwner
            ? fetchAllPages((from, to) => supabase.from('vendas')
              .select('*')
              .eq('ct_id', profile.ct_id)
              .eq('aluno_id', studentId)
              .order('data_venda', { ascending: false }).order('id', { ascending: true })
              .range(from, to))
            : Promise.resolve({ data: [] as Sale[], error: null }),
        ])
        if (attendanceResult.error) throw attendanceResult.error
        if (attendanceCountResult.error) throw attendanceCountResult.error
        if (feesResult.error) throw feesResult.error
        if (graduationsResult.error) throw graduationsResult.error
        if (salesResult.error) throw salesResult.error
        if (active) {
          setNow(new Date())
          setStudent(studentResult.data)
          setCt(ctResult.data)
          setAttendance(attendanceResult.data)
          setAttendanceCount(attendanceCountResult.count ?? 0)
          setFees(feesResult.data)
          setGraduations(graduationsResult.data)
          setSales(salesResult.data)
        }
      } catch (loadError) {
        if (active) {
          setError(getErrorMessage(loadError))
          setStudent(null)
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [id, isOwner, profile?.ct_id, refreshKey])

  if (loading) {
    return <main className="admin-page admin-students-page"><p className="students-state" role="status">Carregando ficha técnica…</p></main>
  }
  if (error || !student) {
    return (
      <main className="admin-page admin-students-page">
        <Link className="students-back-link" to="/admin/alunos"><ArrowLeft size={16} /> Voltar aos alunos</Link>
        <section className="admin-card students-state students-error-state" role="alert">
          <p>{error ?? 'Não foi possível localizar o aluno.'}</p>
          <button className="students-secondary-button" onClick={() => setRefreshKey((key) => key + 1)} type="button"><RefreshCw size={14} /> Tentar novamente</button>
        </section>
      </main>
    )
  }
  if (!now) {
    return <main className="admin-page admin-students-page"><p className="students-state" role="status">Carregando ficha técnica…</p></main>
  }

  const weeklyGoal = Math.max(1, student.frequencia_semanal_meta)
  const thisWeekStart = getMonday(now)
  const thisWeekCount = attendance.filter((item) => {
    const date = attendanceDate(item.data)
    if (!date) return false
    const dateStart = getMonday(date)
    return dateStart.getTime() === thisWeekStart.getTime()
  }).length
  const streak = getWeeklyStreak(attendance, weeklyGoal, now)
  const enrollmentDate = attendanceDate(student.created_at)
  const enrollmentWeeks = enrollmentDate
    ? Math.max(1, Math.ceil((now.getTime() - enrollmentDate.getTime()) / (7 * 24 * 60 * 60 * 1000)))
    : 1
  const expectedCumulative = enrollmentWeeks * weeklyGoal
  const cumulativePercent = expectedCumulative > 0
    ? Math.round((attendanceCount / expectedCumulative) * 100)
    : 0
  const currentRank = student.graduacao_atual
  const ranks = configuredRanks(ct?.regras_graduacao ?? {}, student.modalidade)
  const rankIndex = ranks.findIndex((rank) => rank.toLocaleLowerCase('pt-BR') === currentRank.toLocaleLowerCase('pt-BR'))
  const nextRank = rankIndex >= 0 ? ranks[rankIndex + 1] : null
  const monthsAtRank = student.data_ultima_graduacao
    ? Math.max(0, (now.getFullYear() - new Date(`${student.data_ultima_graduacao}T12:00:00`).getFullYear()) * 12
      + now.getMonth() - new Date(`${student.data_ultima_graduacao}T12:00:00`).getMonth())
    : null
  const checklist = [
    {
      label: 'Termo de aptidão física registrado',
      detail: student.termo_aptidao_fisica ? 'Consta como aceito no cadastro.' : 'Ainda não consta como aceito.',
      complete: student.termo_aptidao_fisica,
    },
    {
      label: 'Meta semanal de frequência',
      detail: `${thisWeekCount} de ${weeklyGoal} treinos registrados nesta semana.`,
      complete: thisWeekCount >= weeklyGoal,
    },
    {
      label: 'Faixa atual na sequência do CT',
      detail: ranks.length === 0
        ? 'O CT não cadastrou uma sequência de faixas para esta modalidade.'
        : rankIndex < 0
          ? 'A graduação atual não aparece na sequência configurada pelo CT.'
          : nextRank
            ? `Próxima faixa configurada: ${nextRank}.`
            : 'A graduação atual é a última faixa configurada.',
      complete: ranks.length > 0 && rankIndex >= 0,
    },
    {
      label: 'Graus registrados',
      detail: `${student.graus_atuais} de 4 graus acompanhados no cadastro.`,
      complete: student.graus_atuais >= 4,
    },
  ]

  return (
    <main className="admin-page admin-students-page students-record-page">
      <Link className="students-back-link" to="/admin/alunos"><ArrowLeft size={16} /> Voltar aos alunos</Link>
      <header className="students-record-header">
        <div>
          <p className="eyebrow">Ficha técnica</p>
          <h1>{student.nome}</h1>
          <p>{student.modalidade} · {student.graduacao_atual} · {statusLabel(student.status)}</p>
        </div>
        {!student.user_id && (
          <Link aria-label="Convidar aluno" className="students-edit-link" to={`/admin/alunos/convidar?aluno_id=${student.id}`}>
            <UserPlus size={15} /> <span className="students-edit-link-label">Convidar</span>
          </Link>
        )}
        <button aria-label="Editar cadastro" className="students-edit-link" onClick={() => setEditing(true)} type="button">
          <Pencil size={15} /> <span className="students-edit-link-label">Editar cadastro</span>
        </button>
      </header>

      <section aria-label="Frequência" className="students-metrics-grid">
        <article className="admin-card students-metric">
          <span>Presenças acumuladas</span>
          <strong>{attendanceCount}</strong>
          <small>{cumulativePercent}% da meta acumulada estimada ({expectedCumulative} treinos)</small>
        </article>
        <article className="admin-card students-metric">
          <span>Sequência semanal</span>
          <strong>{streak} <small>{streak === 1 ? 'semana' : 'semanas'}</small></strong>
          <small>Meta: {weeklyGoal} treinos por semana</small>
        </article>
        <article className="admin-card students-metric">
          <span>Esta semana</span>
          <strong>{thisWeekCount}/{weeklyGoal}</strong>
          <small>{thisWeekCount >= weeklyGoal ? 'Meta semanal alcançada' : 'Treinos registrados'}</small>
        </article>
      </section>
      {thisWeekCount > weeklyGoal && (
        <p className="students-overfrequency" role="status">
          Frequência acima da meta semanal: {thisWeekCount} presenças para uma meta de {weeklyGoal}.
        </p>
      )}

      <section className="admin-card students-record-card">
        <header className="students-section-heading">
          <div><p className="eyebrow">Graduação</p><h2>Preparação e aptidão</h2></div>
          <ClipboardCheck aria-hidden="true" size={19} />
        </header>
        <div className="students-rank-summary">
          <div><span>Graduação atual</span><strong>{currentRank} · {student.graus_atuais} graus</strong></div>
          <div><span>Tempo nesta graduação</span><strong>{monthsAtRank === null ? 'Não informado' : monthsAtRank === 0 ? 'Menos de um mês' : `${monthsAtRank} ${monthsAtRank === 1 ? 'mês' : 'meses'}`}</strong></div>
          <div><span>Próxima faixa configurada</span><strong>{nextRank ?? 'Não definida pelo CT'}</strong></div>
        </div>
        <p className="students-checklist-note">Indicadores disponíveis no cadastro do CT; não representam aprovação ou elegibilidade automática para graduação.</p>
        <ul className="students-checklist">
          {checklist.map((item) => (
            <li key={item.label}>
              <span className={`students-check-icon ${item.complete ? 'is-complete' : ''}`}>{item.complete ? <Check size={14} /> : '–'}</span>
              <span><strong>{item.label}</strong><small>{item.detail}</small></span>
            </li>
          ))}
        </ul>
        {graduations.length > 0 ? (
          <div className="students-history-block">
            <h3>Histórico de graduações</h3>
            <ul className="students-history-list">
              {graduations.map((item) => (
                <li key={item.id}>
                  <strong>{item.faixa_prajied} · {item.graus} graus</strong>
                  <span>{item.modalidade} · {formatDate(item.data_conquista)}</span>
                  {item.observacoes && <small>{item.observacoes}</small>}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="students-inline-empty">Nenhum evento de graduação foi registrado.</p>
        )}
      </section>

      <section className="admin-card students-record-card">
        <header className="students-section-heading"><div><p className="eyebrow">Presenças</p><h2>Histórico de frequência</h2></div></header>
        {attendance.length === 0 ? <p className="students-inline-empty">Nenhuma presença registrada.</p> : (
          <ul className="students-history-list students-attendance-list">
            {attendance.map((item) => (
              <li key={item.id}>
                <strong>{formatDate(item.data)} · {item.duracao_minutos} min</strong>
                <span>{item.metodo.replaceAll('_', ' ')}{item.percepcao_esforco === null ? '' : ` · esforço ${item.percepcao_esforco}/10`}</span>
                {item.anotacoes_tecnicas && <small>{item.anotacoes_tecnicas}</small>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {isOwner && (
        <section className="admin-card students-record-card">
          <header className="students-section-heading"><div><p className="eyebrow">Financeiro</p><h2>Histórico financeiro</h2></div></header>
          {fees.length === 0 && sales.length === 0 ? (
            <p className="students-inline-empty">Nenhuma mensalidade ou venda vinculada ao aluno.</p>
          ) : (
            <ul className="students-history-list">
              {fees.map((fee) => (
                <li key={`fee-${fee.id}`}>
                  <strong>Mensalidade · {formatCurrency(fee.valor)}</strong>
                  <span>Vencimento {formatDate(fee.data_vencimento)} · {fee.status}{fee.forma_pagamento ? ` · ${fee.forma_pagamento}` : ''}</span>
                  {fee.data_pagamento && <small>Pago em {formatDate(fee.data_pagamento)}</small>}
                </li>
              ))}
              {sales.map((sale) => (
                <li key={`sale-${sale.id}`}>
                  <strong>{sale.descricao} · {formatCurrency(sale.valor)}</strong>
                  <span>{sale.categoria} · {formatDate(sale.data_venda)} · {sale.forma_pagamento}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {editing && (
        <StudentEditor
          key={student.id}
          facialFeatureEnabled={Boolean(ct?.tem_chamada_foto || ct?.tem_totem_facial)}
          modalities={ct?.modalidades_ativas ?? []}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            setRefreshKey((key) => key + 1)
          }}
          student={student}
        />
      )}
    </main>
  )
}
