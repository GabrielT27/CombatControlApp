import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, CameraOff, Check, Monitor, Search, ShieldAlert, UserCheck } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { useFaceCamera } from '../hooks/useFaceCamera'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { descriptorToVector, detectFaceDescriptors } from '../lib/faceRecognition'
import { supabase } from '../lib/supabase'
import { enableTotemKiosk, TOTEM_KIOSK_PATH } from '../lib/totemKiosk'
import type { Database } from '../lib/database.types'
import './AdminTotemPage.css'

type Student = Pick<Database['public']['Tables']['alunos']['Row'], 'id' | 'nome' | 'modalidade' | 'graduacao_atual'>
type Attendance = Pick<Database['public']['Tables']['presencas']['Row'], 'id' | 'aluno_id' | 'turma_id' | 'created_at'>
type ClassRow = Database['public']['Tables']['turmas']['Row']
type FaceMatch = Database['public']['Functions']['match_aluno_face']['Returns'][number]
type CTFeatures = Pick<Database['public']['Tables']['cts']['Row'], 'tem_totem_facial' | 'dias_tolerancia_totem'>

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function normalized(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
}

function weekday(date: Date) {
  return ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'][date.getDay()]
}

function isCurrentClass(classItem: ClassRow, modality: string, now = new Date()) {
  if (normalized(classItem.modalidade) !== normalized(modality)) return false
  const [startHour, startMinute] = classItem.horario_inicio.slice(0, 5).split(':').map(Number)
  const [endHour, endMinute] = classItem.horario_fim.slice(0, 5).split(':').map(Number)

  return [-1, 0, 1].some((dayOffset) => {
    const startsAt = new Date(now)
    startsAt.setDate(startsAt.getDate() + dayOffset)
    startsAt.setHours(startHour, startMinute, 0, 0)
    const dayMatches = classItem.dias_semana.some((day) => normalized(day).startsWith(weekday(startsAt)))
    if (!dayMatches) return false

    const endsAt = new Date(startsAt)
    endsAt.setHours(endHour, endMinute, 0, 0)
    if (endsAt <= startsAt) endsAt.setDate(endsAt.getDate() + 1)

    const checkInOpensAt = startsAt.getTime() - 15 * 60 * 1000
    return now.getTime() >= checkInOpensAt && now.getTime() <= endsAt.getTime()
  })
}

function findCurrentClass(classes: ClassRow[], modality: string, now = new Date()) {
  return classes.find((item) => isCurrentClass(item, modality, now)) ?? null
}

function isBeyondFinancialTolerance(dueDate: string, toleranceDays: number) {
  const today = new Date(`${localDate()}T12:00:00`)
  const due = new Date(`${dueDate.slice(0, 10)}T12:00:00`)
  const lateDays = Math.floor((today.getTime() - due.getTime()) / 86_400_000)
  return lateDays > toleranceDays
}

export function AdminTotemPage({ kioskMode = false }: { kioskMode?: boolean }) {
  const { profile } = useAuth()
  const navigate = useNavigate()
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
  const [currentTime, setCurrentTime] = useState(() => new Date())
  const today = localDate()
  const lastFaceMatches = useRef(new Map<string, number>())
  const processingFace = useRef(false)
  const { videoRef, ready: cameraReady, error: cameraError, reset: resetCamera } = useFaceCamera(facialEnabled)

  function startKioskMode() {
    if (!profile?.id) return
    try {
      enableTotemKiosk(profile.id)
      navigate(TOTEM_KIOSK_PATH)
    } catch (storageError) {
      setError(getErrorMessage(storageError, 'Não foi possível registrar a presença.'))
    }
  }

  useEffect(() => {
    const intervalId = window.setInterval(() => setCurrentTime(new Date()), 15_000)
    return () => window.clearInterval(intervalId)
  }, [])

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
        fetchAllPages((from, to) => supabase.from('alunos').select('id, nome, modalidade, graduacao_atual')
          .eq('ct_id', profile.ct_id).eq('status', 'ativo').order('nome')
          .order('id', { ascending: true }).range(from, to)),
        fetchAllPages((from, to) => supabase.from('presencas').select('id, aluno_id, turma_id, created_at')
          .eq('ct_id', profile.ct_id).eq('data', today).order('id', { ascending: true }).range(from, to)),
        fetchAllPages((from, to) => supabase.from('turmas').select('*')
          .eq('ct_id', profile.ct_id).eq('ativa', true).order('horario_inicio')
          .order('id', { ascending: true }).range(from, to)),
        supabase.from('cts').select('tem_totem_facial, dias_tolerancia_totem')
          .eq('id', profile.ct_id).single(),
      ])
      if (active) {
        if (studentsResult.error) setError(getErrorMessage(studentsResult.error))
        else setStudents(studentsResult.data)
        if (attendanceResult.error && !studentsResult.error) setError(getErrorMessage(attendanceResult.error))
        else if (!attendanceResult.error) setTodayAttendance(attendanceResult.data)
        if (classesResult.error && !studentsResult.error) setError(getErrorMessage(classesResult.error))
        else if (!classesResult.error) setClasses(classesResult.data)
        if (ctResult.error && !studentsResult.error) setError(getErrorMessage(ctResult.error))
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
  const present = new Set(todayAttendance.map((item) => `${item.aluno_id}:${item.turma_id ?? ''}`))

  async function checkIn(student: Student, method: 'manual' | 'totem_facial') {
    if (!profile?.ct_id) throw new Error('O perfil não está associado a um CT.')
    setBusyId(student.id)
    const attendanceClass = findCurrentClass(classes, student.modalidade)
    if (!attendanceClass) {
      throw new Error(`Não há aula de ${student.modalidade} no horário. O check-in abre 15 minutos antes da aula.`)
    }
    let existingQuery = supabase.from('presencas')
      .select('id')
      .eq('ct_id', profile.ct_id)
      .eq('aluno_id', student.id)
      .eq('data', today)
    existingQuery = existingQuery.eq('turma_id', attendanceClass.id)
    const { data: existing, error: existingError } = await existingQuery.maybeSingle()
    if (existingError) throw existingError
    if (existing) return false

    const { data: inserted, error: insertError } = await supabase.from('presencas').upsert({
      ct_id: profile.ct_id,
      aluno_id: student.id,
      turma_id: attendanceClass.id,
      data: today,
      metodo: method,
    }, { onConflict: 'aluno_id,turma_id,data', ignoreDuplicates: true }).select('id').maybeSingle()
    if (insertError) throw insertError
    if (!inserted) return false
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
    const currentClass = findCurrentClass(classes, match.modalidade)
    if (!currentClass) {
      setNoticeTone('alert')
      setNotice(`${match.nome} identificado(a), mas não há aula de ${match.modalidade} no horário. O check-in abre 15 minutos antes da aula.`)
      return
    }

    try {
      const feeRequest = profile.role === 'dono'
        ? supabase.from('mensalidades').select('status, data_vencimento')
          .eq('ct_id', profile.ct_id).eq('aluno_id', match.id)
          .in('status', ['pendente', 'atrasado']).lt('data_vencimento', today)
          .order('data_vencimento', { ascending: true }).limit(1)
        : Promise.resolve(null)
      const [feeResult, weeklyResult] = await Promise.all([
        feeRequest,
        supabase.from('presencas').select('id', { count: 'exact', head: true })
          .eq('ct_id', profile.ct_id).eq('aluno_id', match.id)
          .gte('data', weekStart()),
      ])
      if (feeResult?.error) throw feeResult.error
      if (weeklyResult.error) throw weeklyResult.error
      const isLate = feeResult?.data.some((fee) => (
        isBeyondFinancialTolerance(fee.data_vencimento, features?.dias_tolerancia_totem ?? 0)
      )) ?? false
      const registered = await checkIn(student, 'totem_facial')
      const total = (weeklyResult.count ?? 0) + (registered ? 1 : 0)
      setWeeklyProgress(`Treino ${total}/${match.frequencia_semanal_meta} da semana`)
      setNoticeTone(isLate ? 'alert' : 'success')
      setNotice(isLate
        ? `${match.nome}: mensalidade vencida além do prazo de tolerância. Procure a recepção.`
        : `${registered ? 'Presença registrada' : 'Presença já registrada'} para ${match.nome}. Bem-vindo(a)!`)
    } catch (checkinError) {
      setError(getErrorMessage(checkinError, 'Não foi possível registrar a presença.'))
    } finally {
      setBusyId(null)
    }
  }

  const processFaceMatchRef = useRef(processFaceMatch)
  useEffect(() => {
    processFaceMatchRef.current = processFaceMatch
  })

  useEffect(() => {
    const ctId = profile?.ct_id
    if (!facialEnabled || !cameraReady || !ctId) return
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
          p_ct_id: ctId,
        })
        if (matchError) throw matchError
        if (!active) return
        const match = data.find((candidate) => candidate.status === 'ativo') ?? data[0]
        if (match) await processFaceMatchRef.current(match)
      } catch (scanError) {
        if (active) setError(getErrorMessage(scanError, 'Não foi possível registrar a presença.'))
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
    if (busyId) return
    setError(null)
    setNotice(null)
    const currentClass = findCurrentClass(classes, student.modalidade)
    if (!currentClass) {
      setNoticeTone('alert')
      setNotice(`Não há aula de ${student.modalidade} no horário. O check-in abre 15 minutos antes da aula.`)
      return
    }
    if (present.has(`${student.id}:${currentClass.id}`)) {
      setNoticeTone('success')
      setNotice(`A presença de ${student.nome} nesta aula já foi registrada.`)
      return
    }
    try {
      const registered = await checkIn(student, 'manual')
      setNotice(registered
        ? `Presença registrada para ${student.nome} na aula ${currentClass.nome}.`
        : `A presença de ${student.nome} nesta aula já foi registrada.`)
      setNoticeTone('success')
    } catch (checkinError) {
      setError(getErrorMessage(checkinError, 'Não foi possível registrar a presença.'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div className="admin-totem-page">
      <header className="totem-heading">
        <div><p className="totem-kicker">CHECK-IN DO CT</p><h2>Totem Facial</h2><p>Reconhecimento local e registro de presença por turma.</p></div>
        <div className="totem-mode-switch">
          {!kioskMode && (
            <button onClick={startKioskMode} type="button">
              <Monitor size={13} /> Ativar modo quiosque
            </button>
          )}
          {features?.tem_totem_facial && (
            <button className={facialEnabled ? 'is-selected' : ''} onClick={() => {
              if (facialEnabled) {
                resetCamera()
                setFacialEnabled(false)
              } else {
                resetCamera()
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
        </section>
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
      {error && <div className="totem-alert" role="alert">{error}</div>}
      {notice && <div className={`totem-${noticeTone}`} role="status">{noticeTone === 'success' ? <Check size={14} /> : <ShieldAlert size={14} />}{notice}{weeklyProgress && <strong>{weeklyProgress}</strong>}</div>}
      <section className="totem-checkin-card">
        <div className="totem-card-heading"><div><p className="totem-kicker">CHECK-IN POR TURMA</p><h3>Registro manual</h3></div><Camera size={19} /></div>
        <label className="totem-search"><Search size={16} /><input onChange={(event) => setSearch(event.target.value)} placeholder="Buscar aluno por nome ou modalidade" value={search} /></label>
        {loading ? <p className="totem-empty" role="status">Carregando alunos…</p> : visibleStudents.length === 0 ? (
          <p className="totem-empty">{students.length === 0 ? 'Nenhum aluno ativo cadastrado.' : 'Nenhum aluno encontrado para esta busca.'}</p>
        ) : (
          <ul className="totem-student-list">{visibleStudents.map((student) => {
            const currentClass = findCurrentClass(classes, student.modalidade, currentTime)
            const isPresent = currentClass && present.has(`${student.id}:${currentClass.id}`)
            return (
              <li key={student.id}>
                <span className="totem-student-avatar">{student.nome.slice(0, 1).toUpperCase()}</span>
                <span className="totem-student-info"><strong>{student.nome}</strong><small>{student.modalidade} · {student.graduacao_atual}</small></span>
                {isPresent
                  ? <span className="totem-present"><Check size={13} /> Presente</span>
                  : currentClass
                    ? <button disabled={busyId !== null} onClick={() => void manualCheckIn(student)} type="button"><UserCheck size={14} />{busyId === student.id ? 'Salvando…' : 'Registrar'}</button>
                    : <span className="totem-class-unavailable">Sem aula no horário</span>}
              </li>
            )
          })}</ul>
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
