import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, CameraOff, Check, Search, ShieldAlert, UserCheck } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { useFaceCamera } from '../hooks/useFaceCamera'
import { descriptorToVector, detectFaceDescriptors } from '../lib/faceRecognition'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import './AdminTotemPage.css'

type Student = Pick<Database['public']['Tables']['alunos']['Row'], 'id' | 'nome' | 'modalidade' | 'graduacao_atual'>
type Attendance = Pick<Database['public']['Tables']['presencas']['Row'], 'id' | 'aluno_id' | 'created_at'>
type ClassRow = Database['public']['Tables']['turmas']['Row']
type FaceMatch = Database['public']['Functions']['match_aluno_face']['Returns'][number]
type CTFeatures = Pick<Database['public']['Tables']['cts']['Row'], 'tem_totem_facial' | 'dias_tolerancia_totem'>

function messageFromError(error: unknown) {
  return error instanceof Error ? error.message : 'Não foi possível registrar a presença.'
}

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function normalized(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
}

function todayWeekday() {
  return ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'][new Date().getDay()]
}

function isCurrentClass(classItem: ClassRow, modality: string) {
  const dayMatches = classItem.dias_semana.some((day) => normalized(day).startsWith(todayWeekday()))
  if (!dayMatches || normalized(classItem.modalidade) !== normalized(modality)) return false
  const now = new Date()
  const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  return currentTime >= classItem.horario_inicio.slice(0, 5)
    && currentTime <= classItem.horario_fim.slice(0, 5)
}

function isBeyondFinancialTolerance(dueDate: string, toleranceDays: number) {
  const today = new Date(`${localDate()}T12:00:00`)
  const due = new Date(`${dueDate.slice(0, 10)}T12:00:00`)
  const lateDays = Math.floor((today.getTime() - due.getTime()) / 86_400_000)
  return lateDays > toleranceDays
}

export function AdminTotemPage() {
  const { profile } = useAuth()
  const [students, setStudents] = useState<Student[]>([])
  const [todayAttendance, setTodayAttendance] = useState<Attendance[]>([])
  const [classes, setClasses] = useState<ClassRow[]>([])
  const [features, setFeatures] = useState<CTFeatures | null>(null)
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [noticeTone, setNoticeTone] = useState<'success' | 'alert'>('success')
  const [weeklyProgress, setWeeklyProgress] = useState<string | null>(null)
  const [facialEnabled, setFacialEnabled] = useState(false)
  const [confirmFacialMode, setConfirmFacialMode] = useState(false)
  const [facialAcknowledged, setFacialAcknowledged] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const today = localDate()
  const lastFaceMatches = useRef(new Map<string, number>())
  const processingFace = useRef(false)
  const { videoRef, ready: cameraReady, error: cameraError, reset: resetCamera } = useFaceCamera(facialEnabled)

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
      const [studentsResult, attendanceResult, classesResult, ctResult] = await Promise.all([
        supabase.from('alunos').select('id, nome, modalidade, graduacao_atual')
          .eq('ct_id', profile.ct_id).eq('status', 'ativo').order('nome'),
        supabase.from('presencas').select('id, aluno_id, created_at')
          .eq('ct_id', profile.ct_id).eq('data', today).is('turma_id', null),
        supabase.from('turmas').select('*').eq('ct_id', profile.ct_id),
        supabase.from('cts').select('tem_totem_facial, dias_tolerancia_totem')
          .eq('id', profile.ct_id).single(),
      ])
      if (active) {
        if (studentsResult.error) setError(messageFromError(studentsResult.error))
        else setStudents(studentsResult.data)
        if (attendanceResult.error && !studentsResult.error) setError(messageFromError(attendanceResult.error))
        else if (!attendanceResult.error) setTodayAttendance(attendanceResult.data)
        if (classesResult.error && !studentsResult.error) setError(messageFromError(classesResult.error))
        else if (!classesResult.error) setClasses(classesResult.data)
        if (ctResult.error && !studentsResult.error) setError(messageFromError(ctResult.error))
        else if (!ctResult.error) setFeatures(ctResult.data)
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

  async function checkIn(student: Student, method: 'manual' | 'totem_facial', classItem?: ClassRow) {
    if (!profile?.ct_id) throw new Error('O perfil não está associado a um CT.')
    setBusyId(student.id)
    const attendanceClass = classItem ?? null
    let existingQuery = supabase.from('presencas')
      .select('id')
      .eq('ct_id', profile.ct_id)
      .eq('aluno_id', student.id)
      .eq('data', today)
    existingQuery = attendanceClass
      ? existingQuery.eq('turma_id', attendanceClass.id)
      : existingQuery.is('turma_id', null)
    const { data: existing, error: existingError } = await existingQuery.maybeSingle()
    if (existingError) throw existingError
    if (existing) return false

    const { error: insertError } = await supabase.from('presencas').upsert({
      ct_id: profile.ct_id,
      aluno_id: student.id,
      turma_id: attendanceClass?.id ?? null,
      data: today,
      metodo: method,
    }, { onConflict: 'aluno_id,turma_id,data', ignoreDuplicates: true })
    if (insertError) throw insertError
    setRefreshKey((key) => key + 1)
    return true
  }

  async function processFaceMatch(match: FaceMatch) {
    if (!profile?.ct_id) return
    if (match.status !== 'ativo') {
      setNoticeTone('alert')
      setNotice('Cadastro localizado, mas está inativo. Procure a recepção.')
      return
    }
    const now = Date.now()
    if (now - (lastFaceMatches.current.get(match.id) ?? 0) < 20_000) return
    lastFaceMatches.current.set(match.id, now)
    const student = students.find((item) => item.id === match.id)
    if (!student) return
    const currentClass = classes.find((item) => isCurrentClass(item, match.modalidade))
    if (!currentClass) {
      setNoticeTone('alert')
      setNotice(`${match.nome} identificado(a), mas não há aula de ${match.modalidade} acontecendo agora.`)
      return
    }

    try {
      const [feeResult, weeklyResult] = await Promise.all([
        supabase.from('mensalidades').select('status, data_vencimento')
          .eq('ct_id', profile.ct_id).eq('aluno_id', match.id)
          .in('status', ['pendente', 'atrasado']).lt('data_vencimento', today),
        supabase.from('presencas').select('id', { count: 'exact', head: true })
          .eq('ct_id', profile.ct_id).eq('aluno_id', match.id)
          .gte('data', weekStart()),
      ])
      if (feeResult.error) throw feeResult.error
      if (weeklyResult.error) throw weeklyResult.error
      const isLate = feeResult.data.some((fee) => (
        isBeyondFinancialTolerance(fee.data_vencimento, features?.dias_tolerancia_totem ?? 0)
      ))
      const registered = await checkIn(student, 'totem_facial', currentClass)
      const total = (weeklyResult.count ?? 0) + (registered ? 1 : 0)
      setWeeklyProgress(`Treino ${total}/${match.frequencia_semanal_meta} da semana`)
      setNoticeTone(isLate ? 'alert' : 'success')
      setNotice(isLate
        ? `${match.nome}: mensalidade vencida além do prazo de tolerância. Procure a recepção.`
        : `${registered ? 'Presença registrada' : 'Presença já registrada'} para ${match.nome}. Bem-vindo(a)!`)
    } catch (checkinError) {
      setError(messageFromError(checkinError))
    } finally {
      setBusyId(null)
    }
  }

  const processFaceMatchRef = useRef(processFaceMatch)
  useEffect(() => {
    processFaceMatchRef.current = processFaceMatch
  })

  useEffect(() => {
    if (!facialEnabled || !cameraReady || !profile?.ct_id) return
    let active = true
    async function scan() {
      if (!videoRef.current || processingFace.current) return
      processingFace.current = true
      try {
        const detections = await detectFaceDescriptors(videoRef.current)
        if (!active || detections.length === 0) return
        if (detections.length > 1) {
          setNoticeTone('alert')
          setNotice('Aproxime apenas um aluno por vez para o reconhecimento facial.')
          return
        }
        const { data, error: matchError } = await supabase.rpc('match_aluno_face', {
          query_embedding: descriptorToVector(detections[0].descriptor),
          match_threshold: 0.55,
          p_ct_id: profile.ct_id,
        })
        if (matchError) throw matchError
        if (!active) return
        const match = data.find((candidate) => candidate.status === 'ativo') ?? data[0]
        if (match) await processFaceMatchRef.current(match)
      } catch (scanError) {
        if (active) setError(messageFromError(scanError))
      } finally {
        processingFace.current = false
      }
    }
    const intervalId = window.setInterval(() => { void scan() }, 1200)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [cameraReady, facialEnabled, profile?.ct_id, videoRef])

  async function manualCheckIn(student: Student) {
    if (present.has(student.id) || busyId) return
    setError(null)
    setNotice(null)
    try {
      const registered = await checkIn(student, 'manual')
      setNotice(registered ? `Presença registrada para ${student.nome}.` : 'A presença de hoje já foi registrada.')
      setNoticeTone('success')
    } catch (checkinError) {
      setError(checkinError instanceof Error && 'code' in checkinError && checkinError.code === '23505'
        ? 'A presença de hoje já foi registrada.'
        : messageFromError(checkinError))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="admin-totem-page">
      <header className="totem-heading">
        <div><p className="totem-kicker">CHECK-IN DO CT</p><h2>Totem Facial</h2><p>Reconhecimento local e registro de presença por turma.</p></div>
        <div className="totem-mode-switch">
          {features?.tem_totem_facial && (
            <button className={facialEnabled ? 'is-selected' : ''} onClick={() => {
              if (facialEnabled) {
                resetCamera()
                setFacialEnabled(false)
              } else {
                setFacialAcknowledged(false)
                setConfirmFacialMode(true)
              }
              setError(null)
              setNotice(null)
            }} type="button">
              {facialEnabled ? <CameraOff size={13} /> : <Camera size={13} />}
              {facialEnabled ? 'Desligar câmera' : 'Ativar modo facial'}
            </button>
          )}
          <span className="totem-status"><span />{facialEnabled ? 'Modo facial' : 'Modo manual'}</span>
        </div>
      </header>
      {features && !features.tem_totem_facial && (
        <div className="totem-notice"><ShieldAlert size={17} /><span><strong>Totem facial não incluído no plano deste CT.</strong> O registro manual continua disponível.</span></div>
      )}
      {facialEnabled && (
        <section className="totem-camera-card">
          {cameraError ? <p className="totem-alert" role="alert">{cameraError}</p> : (
            <>
              <video autoPlay muted playsInline ref={videoRef} />
              <p>{cameraReady ? 'Câmera ativa. Posicione um aluno por vez no enquadramento.' : 'Conectando à câmera…'}</p>
            </>
          )}
          {confirmFacialMode && (
            <div className="totem-consent-backdrop" onMouseDown={(event) => {
              if (event.target === event.currentTarget) setConfirmFacialMode(false)
            }}>
              <section
                aria-labelledby="totem-consent-title"
                aria-modal="true"
                className="totem-consent-dialog"
                role="dialog"
              >
                <h3 id="totem-consent-title">Antes de ativar o reconhecimento facial</h3>
                <p>
                  A câmera processa a imagem localmente. O sistema só deve comparar alunos com
                  consentimento biométrico específico previamente registrado; os demais podem usar o
                  check-in manual. O vídeo bruto não é enviado para servidores externos.
                </p>
                <label>
                  <input
                    autoFocus
                    checked={facialAcknowledged}
                    onChange={(event) => setFacialAcknowledged(event.target.checked)}
                    type="checkbox"
                  />
                  Confirmo que os alunos reconhecidos possuem consentimento biométrico registrado e que
                  informarei a alternativa de check-in manual.
                </label>
                <footer>
                  <button onClick={() => setConfirmFacialMode(false)} type="button">Cancelar</button>
                  <button
                    disabled={!facialAcknowledged}
                    onClick={() => {
                      setConfirmFacialMode(false)
                      setFacialEnabled(true)
                    }}
                    type="button"
                  >
                    Confirmar e ativar câmera
                  </button>
                </footer>
              </section>
            </div>
          )}
        </section>
      )}
      {error && <div className="totem-alert" role="alert">{error}</div>}
      {notice && <div className={`totem-${noticeTone}`} role="status">{noticeTone === 'success' ? <Check size={14} /> : <ShieldAlert size={14} />}{notice}{weeklyProgress && <strong>{weeklyProgress}</strong>}</div>}
      <section className="totem-checkin-card">
        <div className="totem-card-heading"><div><p className="totem-kicker">CHAMADA SEM TURMA</p><h3>Registro manual</h3></div><Camera size={19} /></div>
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
                : <button disabled={busyId !== null} onClick={() => void manualCheckIn(student)} type="button"><UserCheck size={14} />{busyId === student.id ? 'Salvando…' : 'Registrar'}</button>}
            </li>
          ))}</ul>
        )}
      </section>
    </div>
  )
}

function weekStart() {
  const date = new Date()
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7))
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
