import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Award, ChevronDown, Medal, RefreshCw, Search, Sparkles } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import type { Database, Json } from '../lib/database.types'
import './AdminGraduation.css'

type Student = Pick<
  Database['public']['Tables']['alunos']['Row'],
  | 'id' | 'nome' | 'modalidade' | 'categoria_idade' | 'graduacao_atual'
  | 'graus_atuais' | 'frequencia_semanal_meta' | 'termo_aptidao_fisica'
>
type Graduation = Pick<
  Database['public']['Tables']['graduacoes']['Row'],
  'id' | 'aluno_id' | 'modalidade' | 'faixa_prajied' | 'graus' | 'data_conquista' | 'created_at'
>
type WeeklyAttendance = Database['public']['Functions']['get_admin_weekly_attendance']['Returns'][number]

type Candidate = {
  student: Student
  attendanceCount: number
  rankConfigured: boolean
  nextRank: string | null
  completed: number
  ready: boolean
}

function mondayDate() {
  const date = new Date()
  date.setHours(0, 0, 0, 0)
  const day = (date.getDay() + 6) % 7
  date.setDate(date.getDate() - day)
  return localDate(date)
}

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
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

export function AdminGraduationPage() {
  const { profile } = useAuth()
  const [students, setStudents] = useState<Student[]>([])
  const [attendance, setAttendance] = useState<WeeklyAttendance[]>([])
  const [history, setHistory] = useState<Graduation[]>([])
  const [rules, setRules] = useState<Json>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [modality, setModality] = useState('Todas')
  const [category, setCategory] = useState<'todas' | 'adulto' | 'infantil'>('todas')
  const [query, setQuery] = useState('')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [targetRank, setTargetRank] = useState('')
  const [targetDegrees, setTargetDegrees] = useState('0')
  const [examDate, setExamDate] = useState(() => localDate())
  const [notes, setNotes] = useState('')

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
        const [studentResult, attendanceResult, historyResult, ctResult] = await Promise.all([
          fetchAllPages((from, to) => supabase.from('alunos').select(
            'id, nome, modalidade, categoria_idade, graduacao_atual, graus_atuais, frequencia_semanal_meta, termo_aptidao_fisica',
          ).eq('ct_id', profile.ct_id).eq('status', 'ativo').order('nome')
            .order('id', { ascending: true }).range(from, to)),
          fetchAllPages((from, to) => supabase.rpc('get_admin_weekly_attendance', {
            p_ct_id: profile.ct_id,
            p_week_start: mondayDate(),
          }).order('aluno_id', { ascending: true }).range(from, to)),
          supabase.from('graduacoes').select(
            'id, aluno_id, modalidade, faixa_prajied, graus, data_conquista, created_at',
          ).eq('ct_id', profile.ct_id).order('data_conquista', { ascending: false }).limit(12),
          supabase.from('cts').select('regras_graduacao').eq('id', profile.ct_id).single(),
        ])
        if (studentResult.error) throw studentResult.error
        if (attendanceResult.error) throw attendanceResult.error
        if (historyResult.error) throw historyResult.error
        if (ctResult.error) throw ctResult.error
        if (active) {
          setStudents(studentResult.data)
          setAttendance(attendanceResult.data)
          setHistory(historyResult.data)
          setRules(ctResult.data.regras_graduacao)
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

  const modalities = useMemo(() => [...new Set(students.map((student) => student.modalidade))], [students])
  const candidates = useMemo((): Candidate[] => {
    const counts = new Map(attendance.map(({ aluno_id, attendance_count }) => [aluno_id, attendance_count]))
    return students.map((student) => {
      const ranks = configuredRanks(rules, student.modalidade)
      const index = ranks.findIndex(
        (rank) => rank.toLocaleLowerCase('pt-BR') === student.graduacao_atual.toLocaleLowerCase('pt-BR'),
      )
      const nextRank = index >= 0 ? ranks[index + 1] ?? null : null
      const attendanceCount = counts.get(student.id) ?? 0
      const completed = Number(student.termo_aptidao_fisica)
        + Number(attendanceCount >= student.frequencia_semanal_meta)
        + Number(ranks.length > 0 && index >= 0)
        + Number(student.graus_atuais >= 4)
      return {
        student,
        attendanceCount,
        rankConfigured: ranks.length > 0 && index >= 0,
        nextRank,
        completed,
        ready: completed === 4,
      }
    })
  }, [attendance, rules, students])

  const visibleCandidates = candidates.filter((candidate) => {
    const { student } = candidate
    const matchesModality = modality === 'Todas' || student.modalidade === modality
    const matchesCategory = category === 'todas' || student.categoria_idade === category
    const matchesSearch = !query.trim() || student.nome.toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR'))
    return matchesModality && matchesCategory && matchesSearch
  })
  const selectedStudents = visibleCandidates.filter(({ student }) => selectedIds.has(student.id))
  const allVisibleSelected = visibleCandidates.length > 0 && visibleCandidates.every(({ student }) => selectedIds.has(student.id))
  const selectedModalities = new Set(selectedStudents.map(({ student }) => student.modalidade))
  const rankOptions = selectedModalities.size === 1
    ? configuredRanks(rules, [...selectedModalities][0])
    : []

  function toggleSelected(studentId: string) {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(studentId)) next.delete(studentId)
      else next.add(studentId)
      return next
    })
  }

  function toggleAllVisible() {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (allVisibleSelected) visibleCandidates.forEach(({ student }) => next.delete(student.id))
      else visibleCandidates.forEach(({ student }) => next.add(student.id))
      return next
    })
  }

  async function submitPromotions(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile?.ct_id || selectedStudents.length === 0) return
    if (selectedModalities.size !== 1) {
      setError('Selecione alunos de uma única modalidade por promoção.')
      return
    }
    if (!targetRank.trim()) {
      setError('Defina a faixa ou graduação do exame.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    const promotions = selectedStudents.map(({ student }) => ({
      aluno_id: student.id,
      faixa_prajied: targetRank.trim(),
      graus: Number(targetDegrees),
      data_conquista: examDate,
      observacoes: notes.trim() || null,
    }))
    const { error: promotionError } = await supabase.rpc('promote_students', {
      p_promotions: promotions,
    })
    if (promotionError) {
      setError(getErrorMessage(promotionError))
      setBusy(false)
      return
    }
    setNotice(`${promotions.length} ${promotions.length === 1 ? 'graduação registrada' : 'graduações registradas'} com sucesso.`)
    setSelectedIds(new Set())
    setTargetRank('')
    setTargetDegrees('0')
    setNotes('')
    setBusy(false)
    setRefreshKey((key) => key + 1)
  }

  return (
    <div className="admin-graduation-page">
      <header className="graduation-heading">
        <div>
          <p className="graduation-kicker">EVOLUÇÃO TÉCNICA</p>
          <h2>Graduações &amp; Exames</h2>
          <p>Acompanhe critérios de preparação e registre as conquistas dos alunos.</p>
        </div>
        <div className="graduation-heading-count"><Award size={17} /><strong>{candidates.filter((candidate) => candidate.ready).length}</strong><span>aptos no checklist</span></div>
      </header>
      {error && <div className="graduation-alert" role="alert">{error}</div>}
      {notice && <div className="graduation-notice" role="status">{notice}</div>}

      <section className="graduation-criteria" aria-label="Critérios do checklist">
        <strong>Checklist de preparação</strong>
        <span>Termo de aptidão física</span><span>Meta de treinos desta semana</span>
        <span>Faixa configurada pelo CT</span><span>4 graus acompanhados no cadastro</span>
        <small>O checklist auxilia a avaliação do professor e não substitui os requisitos esportivos definidos pelo CT.</small>
      </section>

      <section className="graduation-toolbar">
        <label className="graduation-search"><Search size={15} /><input onChange={(event) => setQuery(event.target.value)} placeholder="Buscar aluno" value={query} /></label>
        <label><span>Modalidade</span><select onChange={(event) => { setModality(event.target.value); setSelectedIds(new Set()) }} value={modality}><option>Todas</option>{modalities.map((item) => <option key={item}>{item}</option>)}</select></label>
        <label><span>Categoria</span><select onChange={(event) => { setCategory(event.target.value as typeof category); setSelectedIds(new Set()) }} value={category}><option value="todas">Todas</option><option value="adulto">Adulto</option><option value="infantil">Infantil</option></select></label>
        <button aria-label="Atualizar fila" className="graduation-icon-button" disabled={loading} onClick={() => setRefreshKey((key) => key + 1)} type="button"><RefreshCw size={15} /></button>
      </section>

      {loading ? <div className="graduation-empty" role="status">Carregando fila…</div> : visibleCandidates.length === 0 ? (
        <div className="graduation-empty"><Medal size={24} /><strong>Nenhum aluno nesta fila</strong><span>Confira os filtros ou cadastre alunos ativos no CT.</span></div>
      ) : (
        <div className="graduation-table-wrap">
          <table className="graduation-table">
            <thead><tr>
              <th><label className="graduation-checkbox-target"><input aria-label="Selecionar todos os alunos visíveis" checked={allVisibleSelected} onChange={toggleAllVisible} type="checkbox" /></label></th>
              <th>Aluno</th><th>Modalidade / categoria</th><th>Graduação atual</th><th>Checklist</th><th>Próxima etapa</th>
            </tr></thead>
            <tbody>{visibleCandidates.map(({ student, attendanceCount, rankConfigured, nextRank, completed, ready }) => (
              <tr key={student.id}>
                <td><label className="graduation-checkbox-target"><input aria-label={`Selecionar ${student.nome}`} checked={selectedIds.has(student.id)} onChange={() => toggleSelected(student.id)} type="checkbox" /></label></td>
                <td><strong>{student.nome}</strong></td>
                <td>{student.modalidade}<small>{student.categoria_idade === 'adulto' ? 'Adulto' : 'Infantil'}</small></td>
                <td>{student.graduacao_atual}<small>{student.graus_atuais} graus</small></td>
                <td><span className={`graduation-checklist-badge ${ready ? 'is-ready' : ''}`}>{completed}/4 {ready ? 'APTO' : 'EM PREPARAÇÃO'}</span><small>{attendanceCount}/{student.frequencia_semanal_meta} treinos nesta semana</small></td>
                <td>{rankConfigured ? nextRank ?? 'Última faixa configurada' : 'Configurar sequência no CT'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {selectedStudents.length > 0 && (
        <form className="graduation-promotion-form" onSubmit={(event) => void submitPromotions(event)}>
          <header><div><Sparkles size={17} /><strong>Registrar exame / promoção</strong></div><span>{selectedStudents.length} selecionado(s)</span></header>
          {selectedModalities.size > 1 && <p className="graduation-alert">A promoção em lote só permite uma modalidade por vez.</p>}
          <div className="graduation-form-grid">
            <label>Faixa / Prajied<input autoComplete="off" list="graduation-rank-options" maxLength={100} onChange={(event) => setTargetRank(event.target.value)} required value={targetRank} /><datalist id="graduation-rank-options">{rankOptions.map((rank) => <option key={rank} value={rank} />)}</datalist></label>
            <label>Graus<input max="4" min="0" onChange={(event) => setTargetDegrees(event.target.value)} required type="number" value={targetDegrees} /></label>
            <label>Data do exame<input onChange={(event) => setExamDate(event.target.value)} required type="date" value={examDate} /></label>
            <label>Observações<input maxLength={500} onChange={(event) => setNotes(event.target.value)} placeholder="Opcional" value={notes} /></label>
          </div>
          <footer><button className="graduation-submit" disabled={busy || selectedModalities.size !== 1} type="submit">{busy ? 'Registrando…' : `Confirmar promoção de ${selectedStudents.length}`}</button></footer>
        </form>
      )}

      <section className="graduation-history">
        <header><div><p className="graduation-kicker">REGISTROS</p><h3>Graduações recentes</h3></div><ChevronDown size={16} /></header>
        {history.length === 0 ? <p>Nenhuma graduação registrada ainda.</p> : (
          <ul>{history.map((item) => (
            <li key={item.id}><span className="graduation-history-icon"><Award size={15} /></span><span><strong>{item.faixa_prajied} · {item.graus} graus</strong><small>{item.modalidade} · {students.find((student) => student.id === item.aluno_id)?.nome ?? 'Aluno'} </small></span><time>{new Date(`${item.data_conquista}T12:00:00`).toLocaleDateString('pt-BR')}</time></li>
          ))}</ul>
        )}
      </section>
    </div>
  )
}
