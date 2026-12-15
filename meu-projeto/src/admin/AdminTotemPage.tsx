import { useEffect, useMemo, useState } from 'react'
import { Camera, Check, Search, ShieldAlert, UserCheck } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import './AdminTotemPage.css'

type Student = Pick<Database['public']['Tables']['alunos']['Row'], 'id' | 'nome' | 'modalidade' | 'graduacao_atual'>
type Attendance = Pick<Database['public']['Tables']['presencas']['Row'], 'id' | 'aluno_id' | 'created_at'>

function messageFromError(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível registrar a presença.'
}

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function AdminTotemPage() {
  const { profile } = useAuth()
  const [students, setStudents] = useState<Student[]>([])
  const [todayAttendance, setTodayAttendance] = useState<Attendance[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const today = localDate()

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
      const [studentsResult, attendanceResult] = await Promise.all([
        supabase.from('alunos').select('id, nome, modalidade, graduacao_atual')
          .eq('ct_id', profile.ct_id).eq('status', 'ativo').order('nome'),
        supabase.from('presencas').select('id, aluno_id, created_at')
          .eq('ct_id', profile.ct_id).eq('data', today).is('turma_id', null),
      ])
      if (active) {
        if (studentsResult.error) setError(messageFromError(studentsResult.error))
        else setStudents(studentsResult.data)
        if (attendanceResult.error && !studentsResult.error) setError(messageFromError(attendanceResult.error))
        else if (!attendanceResult.error) setTodayAttendance(attendanceResult.data)
        setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [profile?.ct_id, refreshKey, today])

  const visibleStudents = useMemo(() => {
    const text = search.trim().toLocaleLowerCase('pt-BR')
    return students.filter((student) => !text || `${student.nome} ${student.modalidade}`.toLocaleLowerCase('pt-BR').includes(text))
  }, [search, students])
  const present = new Set(todayAttendance.map((item) => item.aluno_id))

  async function checkIn(student: Student) {
    if (!profile?.ct_id || present.has(student.id) || busyId) return
    setBusyId(student.id)
    setError(null)
    setNotice(null)
    const { error: insertError } = await supabase.from('presencas').upsert({
      ct_id: profile.ct_id,
      aluno_id: student.id,
      turma_id: null,
      data: today,
      metodo: 'manual',
    }, { onConflict: 'aluno_id,turma_id,data', ignoreDuplicates: true })
    if (insertError) setError(insertError.code === '23505'
      ? 'A presença de hoje já foi registrada.'
      : messageFromError(insertError))
    else {
      setNotice(`Presença registrada para ${student.nome}.`)
      setRefreshKey((key) => key + 1)
    }
    setBusyId(null)
  }

  return (
    <div className="admin-totem-page">
      <header className="totem-heading">
        <div><p className="totem-kicker">CHECK-IN DO CT</p><h2>Totem Facial</h2><p>Consulte os check-ins e registre a presença do aluno.</p></div>
        <div className="totem-status"><span /> Modo manual</div>
      </header>
      <div className="totem-notice"><ShieldAlert size={17} /><span><strong>Check-in facial ainda não está configurado.</strong> Esta tela oferece registro manual enquanto a câmera e o modelo biométrico não são conectados.</span></div>
      {error && <div className="totem-alert" role="alert">{error}</div>}
      {notice && <div className="totem-success" role="status"><Check size={14} />{notice}</div>}
      <section className="totem-checkin-card">
        <div className="totem-card-heading"><div><p className="totem-kicker">CHAMADA SEM TURMA</p><h3>Registrar presença</h3></div><Camera size={19} /></div>
        <label className="totem-search"><Search size={16} /><input onChange={(event) => setSearch(event.target.value)} placeholder="Buscar aluno por nome ou modalidade" value={search} /></label>
        {loading ? <p className="totem-empty" role="status">Carregando alunos…</p> : visibleStudents.length === 0 ? (
          <p className="totem-empty">{students.length === 0 ? 'Nenhum aluno ativo cadastrado.' : 'Nenhum aluno encontrado para esta busca.'}</p>
        ) : (
          <ul className="totem-student-list">{visibleStudents.map((student) => (
            <li key={student.id}>
              <span className="totem-student-avatar">{student.nome.slice(0, 1).toUpperCase()}</span>
              <span className="totem-student-info"><strong>{student.nome}</strong><small>{student.modalidade} · {student.graduacao_atual}</small></span>
              {present.has(student.id)
                ? <span className="totem-present"><Check size={13} /> Presente</span>
                : <button disabled={busyId !== null} onClick={() => void checkIn(student)} type="button"><UserCheck size={14} />{busyId === student.id ? 'Salvando…' : 'Registrar'}</button>}
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  )
}
