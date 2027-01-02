import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Archive, CalendarDays, Camera, Check, ClipboardCheck, Pencil, Plus, RefreshCw, X } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import { PhotoAttendance } from './PhotoAttendance'
import './AdminClasses.css'

type ClassRow = Database['public']['Tables']['turmas']['Row']
type Student = Pick<Database['public']['Tables']['alunos']['Row'], 'id' | 'nome' | 'modalidade' | 'status' | 'consentimento_imagem'>
type Teacher = Pick<Database['public']['Tables']['perfis']['Row'], 'id' | 'nome'>
type ClassForm = Pick<ClassRow, 'nome' | 'modalidade' | 'dias_semana' | 'horario_inicio' | 'horario_fim' | 'professor_id'>
type CTFeatures = Pick<Database['public']['Tables']['cts']['Row'], 'tem_chamada_foto'>

const weekdays = [
  ['segunda', 'Seg'],
  ['terca', 'Ter'],
  ['quarta', 'Qua'],
  ['quinta', 'Qui'],
  ['sexta', 'Sex'],
  ['sabado', 'Sáb'],
  ['domingo', 'Dom'],
] as const

const emptyForm: ClassForm = {
  nome: '',
  modalidade: '',
  dias_semana: [],
  horario_inicio: '18:00',
  horario_fim: '19:00',
  professor_id: null,
}

function todayDate() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export function AdminClassesPage() {
  const { profile } = useAuth()
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [students, setStudents] = useState<Student[]>([])
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [modalities, setModalities] = useState<string[]>([])
  const [features, setFeatures] = useState<CTFeatures>({ tem_chamada_foto: false })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [editor, setEditor] = useState<ClassRow | null | undefined>(undefined)
  const [attendanceClass, setAttendanceClass] = useState<ClassRow | null>(null)
  const [photoClass, setPhotoClass] = useState<ClassRow | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      if (!profile?.ct_id) {
        setError('O perfil não está associado a um CT.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      try {
        const [classResult, studentResult, teacherResult, ctResult] = await Promise.all([
          fetchAllPages((from, to) => supabase.from('turmas').select('*')
            .eq('ct_id', profile.ct_id).eq('ativa', true).order('horario_inicio')
            .order('id', { ascending: true }).range(from, to)),
          fetchAllPages((from, to) => supabase.from('alunos').select('id, nome, modalidade, status, consentimento_imagem')
            .eq('ct_id', profile.ct_id).eq('status', 'ativo').order('nome')
            .order('id', { ascending: true }).range(from, to)),
          fetchAllPages((from, to) => supabase.from('perfis').select('id, nome').eq('ct_id', profile.ct_id)
            .in('role', ['dono', 'professor']).order('nome')
            .order('id', { ascending: true }).range(from, to)),
          supabase.from('cts').select('modalidades_ativas, tem_chamada_foto').eq('id', profile.ct_id).single(),
        ])
        if (classResult.error) throw classResult.error
        if (studentResult.error) throw studentResult.error
        if (teacherResult.error) throw teacherResult.error
        if (ctResult.error) throw ctResult.error
        if (active) {
          setClasses(classResult.data)
          setStudents(studentResult.data)
          setTeachers(teacherResult.data)
          setModalities(ctResult.data.modalidades_ativas)
          setFeatures({ tem_chamada_foto: ctResult.data.tem_chamada_foto })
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

  const groupedClasses = useMemo(() => weekdays.map(([key, label]) => ({
    key,
    label,
    rows: classes.filter((item) => item.dias_semana.some((day) => {
      const normalized = day.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
      return normalized.startsWith(key)
    })),
  })), [classes])

  function saved() {
    setEditor(undefined)
    setRefreshKey((key) => key + 1)
  }

  async function archiveClass(item: ClassRow) {
    if (!window.confirm(`Arquivar a turma “${item.nome}”? As presenças registradas serão mantidas.`)) return
    setError(null)
    const { error: archiveError } = await supabase.from('turmas')
      .update({ ativa: false }).eq('id', item.id).eq('ct_id', profile?.ct_id ?? '')
    if (archiveError) {
      setError(getErrorMessage(archiveError))
      return
    }
    setRefreshKey((key) => key + 1)
  }

  return (
    <div className="admin-classes-page">
      <header className="classes-heading">
        <div>
          <p className="classes-kicker">ROTINA DO CT</p>
          <h2>Turmas &amp; Grade</h2>
          <p>Organize horários, professores e chamada das aulas.</p>
        </div>
        <button className="classes-primary-button" onClick={() => setEditor(null)} type="button">
          <Plus size={16} /> Nova turma
        </button>
      </header>
      {error && <div className="classes-error" role="alert">{error}</div>}
      {loading ? (
        <div className="classes-state" role="status">Carregando grade…</div>
      ) : classes.length === 0 ? (
        <div className="classes-state">
          <CalendarDays size={25} />
          <strong>Nenhuma turma ativa cadastrada</strong>
          <span>Crie uma turma ativa para organizar a grade e registrar presenças.</span>
          <button className="classes-secondary-button" onClick={() => setEditor(null)} type="button"><Plus size={15} /> Cadastrar turma</button>
        </div>
      ) : (
        <section className="classes-week-grid" aria-label="Grade semanal">
          {groupedClasses.map(({ key, label, rows }) => (
            <article className="classes-day-card" key={key}>
              <header><span>{label}</span><small>{rows.length} {rows.length === 1 ? 'aula' : 'aulas'}</small></header>
              {rows.length === 0 ? <p className="classes-day-empty">Sem aulas</p> : (
                <div className="classes-day-list">
                  {rows.map((item) => (
                    <div className="classes-schedule-card" key={`${key}-${item.id}`}>
                      <div className="classes-schedule-time">{item.horario_inicio.slice(0, 5)}<span>— {item.horario_fim.slice(0, 5)}</span></div>
                      <strong>{item.nome}</strong>
                      <span className="classes-modality">{item.modalidade}</span>
                      <span className="classes-teacher">{teachers.find((teacher) => teacher.id === item.professor_id)?.nome ?? 'Professor não definido'}</span>
                      <div className="classes-actions">
                        <button aria-label={`Fazer chamada de ${item.nome}`} onClick={() => setAttendanceClass(item)} title="Fazer chamada" type="button"><ClipboardCheck size={14} /></button>
                        {features.tem_chamada_foto && <button aria-label={`Chamada por foto de ${item.nome}`} onClick={() => setPhotoClass(item)} title="Chamada por foto" type="button"><Camera size={14} /></button>}
                        <button aria-label={`Editar ${item.nome}`} onClick={() => setEditor(item)} title="Editar turma" type="button"><Pencil size={14} /></button>
                        <button aria-label={`Arquivar ${item.nome}`} onClick={() => void archiveClass(item)} title="Arquivar turma" type="button"><Archive size={14} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </article>
          ))}
        </section>
      )}
      {!loading && classes.length > 0 && (
        <button className="classes-refresh-button" disabled={loading} onClick={() => setRefreshKey((key) => key + 1)} type="button">
          <RefreshCw size={13} /> Atualizar grade
        </button>
      )}
      {editor !== undefined && (
        <ClassEditor
          classItem={editor}
          ctId={profile?.ct_id ?? ''}
          modalities={modalities}
          onClose={() => setEditor(undefined)}
          onSaved={saved}
          teachers={teachers}
        />
      )}
      {attendanceClass && (
        <AttendanceSheet
          classItem={attendanceClass}
          ctId={profile?.ct_id ?? ''}
          onClose={() => setAttendanceClass(null)}
          students={students.filter((student) => student.modalidade === attendanceClass.modalidade)}
        />
      )}
      {photoClass && profile?.ct_id && (
        <PhotoAttendance
          classItem={photoClass}
          ctId={profile.ct_id}
          onClose={() => {
            setPhotoClass(null)
            setRefreshKey((key) => key + 1)
          }}
          students={students.filter((student) => student.modalidade === photoClass.modalidade)}
        />
      )}
    </div>
  )
}

function ClassEditor({
  classItem,
  ctId,
  modalities,
  teachers,
  onClose,
  onSaved,
}: {
  classItem: ClassRow | null
  ctId: string
  modalities: string[]
  teachers: Teacher[]
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<ClassForm>(() => classItem
    ? {
      nome: classItem.nome,
      modalidade: classItem.modalidade,
      dias_semana: classItem.dias_semana,
      horario_inicio: classItem.horario_inicio.slice(0, 5),
      horario_fim: classItem.horario_fim.slice(0, 5),
      professor_id: classItem.professor_id,
    }
    : { ...emptyForm, modalidade: modalities[0] ?? '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (form.dias_semana.length === 0) {
      setError('Selecione pelo menos um dia da semana.')
      return
    }
    if (form.horario_fim <= form.horario_inicio) {
      setError('O horário de término precisa ser depois do horário de início.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const payload = {
        ...form,
        ct_id: ctId,
        professor_id: form.professor_id || null,
      }
      const result = classItem
        ? await supabase.from('turmas').update(payload).eq('id', classItem.id).eq('ct_id', ctId)
        : await supabase.from('turmas').insert(payload)
      if (result.error) throw result.error
      onSaved()
    } catch (saveError) {
      setError(getErrorMessage(saveError))
    } finally {
      setBusy(false)
    }
  }

  function toggleDay(day: string) {
    setForm((current) => ({
      ...current,
      dias_semana: current.dias_semana.includes(day)
        ? current.dias_semana.filter((item) => item !== day)
        : [...current.dias_semana, day],
    }))
  }

  return (
    <div className="classes-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="class-editor-title" aria-modal="true" className="classes-modal" role="dialog">
        <header><div><p className="classes-kicker">GRADE DO CT</p><h3 id="class-editor-title">{classItem ? 'Editar turma' : 'Nova turma'}</h3></div><button aria-label="Fechar" onClick={onClose} type="button"><X size={18} /></button></header>
        <form onSubmit={(event) => void submit(event)}>
          <label>Nome da turma<input maxLength={100} onChange={(event) => setForm({ ...form, nome: event.target.value })} required value={form.nome} /></label>
          <label>Modalidade<select onChange={(event) => setForm({ ...form, modalidade: event.target.value })} required value={form.modalidade}><option value="">Selecione</option>{modalities.map((modality) => <option key={modality}>{modality}</option>)}</select></label>
          <fieldset><legend>Dias da semana</legend><div className="classes-weekday-options">{weekdays.map(([day, label]) => <label key={day}><input checked={form.dias_semana.includes(day)} onChange={() => toggleDay(day)} type="checkbox" />{label}</label>)}</div></fieldset>
          <div className="classes-time-row"><label>Início<input onChange={(event) => setForm({ ...form, horario_inicio: event.target.value })} required type="time" value={form.horario_inicio} /></label><label>Término<input onChange={(event) => setForm({ ...form, horario_fim: event.target.value })} required type="time" value={form.horario_fim} /></label></div>
          <label>Professor<select onChange={(event) => setForm({ ...form, professor_id: event.target.value || null })} value={form.professor_id ?? ''}><option value="">Sem professor definido</option>{teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.nome}</option>)}</select></label>
          {error && <p className="classes-error" role="alert">{error}</p>}
          <footer><button className="classes-secondary-button" onClick={onClose} type="button">Cancelar</button><button className="classes-primary-button" disabled={busy} type="submit">{busy ? 'Salvando…' : classItem ? 'Salvar alterações' : 'Criar turma'}</button></footer>
        </form>
      </section>
    </div>
  )
}

function AttendanceSheet({
  classItem,
  ctId,
  students,
  onClose,
}: {
  classItem: ClassRow
  ctId: string
  students: Student[]
  onClose: () => void
}) {
  const [presentIds, setPresentIds] = useState<Set<string>>(new Set())
  const [busyId, setBusyId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const date = todayDate()

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError(null)
      const { data, error: loadError } = await fetchAllPages((from, to) => supabase.from('presencas')
        .select('aluno_id').eq('ct_id', ctId).eq('turma_id', classItem.id).eq('data', date)
        .order('aluno_id', { ascending: true }).range(from, to))
      if (loadError) {
        if (active) setError(getErrorMessage(loadError))
      } else if (active) {
        setPresentIds(new Set(data.map((row) => row.aluno_id)))
      }
      if (active) setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [classItem.id, ctId, date])

  async function markPresent(studentId: string) {
    if (presentIds.has(studentId) || busyId) return
    setBusyId(studentId)
    setError(null)
    const { error: insertError } = await supabase.from('presencas').upsert({
      ct_id: ctId,
      aluno_id: studentId,
      turma_id: classItem.id,
      data: date,
      metodo: 'manual',
    }, { onConflict: 'aluno_id,turma_id,data', ignoreDuplicates: true })
    if (insertError) {
      setError(getErrorMessage(insertError))
    } else {
      setPresentIds((current) => new Set(current).add(studentId))
    }
    setBusyId(null)
  }

  return (
    <div className="classes-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="attendance-title" aria-modal="true" className="classes-modal attendance-modal" role="dialog">
        <header><div><p className="classes-kicker">CHAMADA · {new Date(`${date}T12:00:00`).toLocaleDateString('pt-BR')}</p><h3 id="attendance-title">{classItem.nome}</h3></div><button aria-label="Fechar" onClick={onClose} type="button"><X size={18} /></button></header>
        <p className="attendance-subtitle">{classItem.modalidade} · {presentIds.size} de {students.length} presenças</p>
        {error && <p className="classes-error" role="alert">{error}</p>}
        {loading ? <p className="classes-state" role="status">Carregando lista de presença…</p> : students.length === 0 ? (
          <p className="classes-state">Não há alunos ativos desta modalidade para chamada.</p>
        ) : (
          <ul className="attendance-student-list">
            {students.map((student) => {
              const present = presentIds.has(student.id)
              return <li key={student.id}>
                <span className="attendance-student-avatar">{student.nome.slice(0, 1).toUpperCase()}</span>
                <strong>{student.nome}</strong>
                <button aria-label={present ? `${student.nome} presente` : `Marcar ${student.nome} como presente`} className={present ? 'is-present' : ''} disabled={present || busyId !== null} onClick={() => void markPresent(student.id)} type="button">
                  {present ? <><Check size={14} /> Presente</> : busyId === student.id ? 'Salvando…' : 'Marcar presença'}
                </button>
              </li>
            })}
          </ul>
        )}
        <footer><span>A chamada por foto poderá ser conectada nesta tela.</span><button className="classes-secondary-button" onClick={onClose} type="button">Concluir</button></footer>
      </section>
    </div>
  )
}
