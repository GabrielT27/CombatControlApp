import { useEffect, useMemo, useState, type ChangeEvent } from 'react'
import { Camera, CameraOff, Check, ImagePlus, ScanFace, X } from 'lucide-react'
import { useFaceCamera } from '../hooks/useFaceCamera'
import { getErrorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'
import { descriptorToVector, detectFaceDescriptors } from '../lib/faceRecognition'

type ClassRow = Database['public']['Tables']['turmas']['Row']
type Student = Pick<
  Database['public']['Tables']['alunos']['Row'],
  'id' | 'nome' | 'consentimento_imagem'
>
type FaceReview = {
  box: { x: number; y: number; width: number; height: number }
  studentId: string
  confidence: number | null
}

function localDate() {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

export function PhotoAttendance({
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
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [dimensions, setDimensions] = useState({ width: 1, height: 1 })
  const [faces, setFaces] = useState<FaceReview[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [completed, setCompleted] = useState(false)
  const [publishToWall, setPublishToWall] = useState(false)
  const [publicationConsentConfirmed, setPublicationConsentConfirmed] = useState(false)
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const { videoRef, ready: cameraReady, error: cameraError, reset: resetCamera } = useFaceCamera(cameraEnabled)

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  const eligibleStudentIds = useMemo(() => new Set(students.map((student) => student.id)), [students])
  const selectedIds = useMemo(() => new Set(
    faces.map((face) => face.studentId).filter((studentId) => eligibleStudentIds.has(studentId)),
  ), [eligibleStudentIds, faces])

  async function analyzeImage(event: ChangeEvent<HTMLInputElement>) {
    const selectedFile = event.target.files?.[0]
    event.target.value = ''
    if (!selectedFile) return
    await analyzeFile(selectedFile)
  }

  async function analyzeFile(selectedFile: File) {
    if (!selectedFile.type.startsWith('image/')) {
      setError('Selecione um arquivo de imagem válido.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    setFaces([])
    setPublishToWall(false)
    setPublicationConsentConfirmed(false)
    setFile(selectedFile)
    setPreviewUrl(URL.createObjectURL(selectedFile))
    try {
      const image = new Image()
      image.src = URL.createObjectURL(selectedFile)
      try {
        await image.decode()
        setDimensions({ width: image.naturalWidth, height: image.naturalHeight })
        const detections = await detectFaceDescriptors(image)
        if (detections.length === 0) {
          setNotice('Nenhum rosto detectado. Escolha outra foto com rostos visíveis.')
          return
        }
        const results = await Promise.all(detections.map(async (detection) => {
          const { data, error: matchError } = await supabase.rpc('match_aluno_face', {
            query_embedding: descriptorToVector(detection.descriptor),
            match_threshold: 0.55,
            p_ct_id: ctId,
          })
          if (matchError) throw matchError
          const match = data.find((candidate) => (
            candidate.status === 'ativo' && eligibleStudentIds.has(candidate.id)
          ))
          return {
            box: detection.detection.box,
            studentId: match?.id ?? '',
            confidence: match ? Math.max(0, 1 - match.distancia / 0.55) : null,
          }
        }))
        const assignedStudentIds = new Set<string>()
        const uniqueResults = results.map((face) => {
          if (!face.studentId || assignedStudentIds.has(face.studentId)) {
            return { ...face, studentId: '', confidence: null }
          }
          assignedStudentIds.add(face.studentId)
          return face
        })
        setFaces(uniqueResults)
        setNotice(`${results.length} rosto(s) detectado(s). Revise cada identificação antes de confirmar.`)
      } finally {
        URL.revokeObjectURL(image.src)
      }
    } catch (analysisError) {
      setError(getErrorMessage(analysisError, 'Não foi possível analisar a foto.'))
    } finally {
      setBusy(false)
    }
  }

  async function capturePhoto() {
    const video = videoRef.current
    if (!video || !cameraReady) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    canvas.getContext('2d')?.drawImage(video, 0, 0)
    const imageBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!imageBlob) {
      setError('Não foi possível capturar a foto da câmera.')
      return
    }
    resetCamera()
    setCameraEnabled(false)
    await analyzeFile(new File([imageBlob], `aula-${Date.now()}.jpg`, { type: 'image/jpeg' }))
  }

  function chooseStudent(faceIndex: number, studentId: string) {
    setFaces((current) => current.map((face, index) => (
      index === faceIndex ? { ...face, studentId, confidence: null } : face
    )))
  }

  async function confirmAttendance() {
    if (busy || completed) return
    const chosen = Array.from(new Map(
      faces.filter((face) => eligibleStudentIds.has(face.studentId))
        .map((face) => [face.studentId, face]),
    ).entries())
    if (!chosen.length) {
      setError('Confirme ao menos um aluno identificado.')
      return
    }
    if (publishToWall) {
      if (chosen.length !== faces.length || !publicationConsentConfirmed) {
        setError('Identifique todos os rostos detectados e confirme a autorização de uso de imagem de todas as pessoas na foto.')
        return
      }
      const withoutImageConsent = chosen
        .map(([studentId]) => students.find((student) => student.id === studentId))
        .filter((student) => !student?.consentimento_imagem)
      if (withoutImageConsent.length > 0) {
        setError('A foto só pode ser publicada se todos os alunos identificados tiverem autorizado o uso de imagem.')
        return
      }
      if (!file) {
        setError('Selecione uma foto antes de publicar no mural.')
        return
      }
    }

    setBusy(true)
    setError(null)
    setNotice(null)
    const date = localDate()
    const { error: attendanceError } = await supabase.from('presencas').upsert(
      chosen.map(([studentId, face]) => ({
        ct_id: ctId,
        aluno_id: studentId,
        turma_id: classItem.id,
        data: date,
        metodo: 'foto_turma' as const,
        confianca: face.confidence,
      })),
      { onConflict: 'aluno_id,turma_id,data', ignoreDuplicates: true },
    )
    if (attendanceError) {
      setError(`Não foi possível salvar as presenças: ${getErrorMessage(attendanceError)}`)
      setBusy(false)
      return
    }

    if (publishToWall && file) {
      const extension = file.name.split('.').pop()?.toLocaleLowerCase('pt-BR') || 'jpg'
      const imagePath = `${ctId}/${classItem.id}/${date}/${crypto.randomUUID()}.${extension}`
      const { error: uploadError } = await supabase.storage
        .from('ct-class-photos')
        .upload(imagePath, file, { contentType: file.type, upsert: false })
      if (uploadError) {
        setError(`Presenças registradas, mas a foto não foi publicada: ${getErrorMessage(uploadError)}`)
        setBusy(false)
        return
      }
      const names = chosen.map(([studentId]) => students.find((student) => student.id === studentId)?.nome)
        .filter((name): name is string => Boolean(name))
      const { error: announcementError } = await supabase.from('comunicados').insert({
        ct_id: ctId,
        titulo: `Aula de ${classItem.modalidade}`,
        conteudo: `Registro da aula ${classItem.nome}: ${names.join(', ')}.`,
        imagem_url: imagePath,
        data_evento: date,
      })
      if (announcementError) {
        const { error: cleanupError } = await supabase.storage.from('ct-class-photos').remove([imagePath])
        setError(
          cleanupError
            ? `Presenças registradas, mas a publicação falhou (${getErrorMessage(announcementError)}) e a foto permaneceu no armazenamento (${getErrorMessage(cleanupError)}).`
            : `Presenças registradas, mas não foi possível publicar no mural: ${getErrorMessage(announcementError)}`,
        )
        setBusy(false)
        return
      }
    }

    setNotice(`${chosen.length} aluno(s) processado(s). Presenças duplicadas foram ignoradas.${publishToWall ? ' Foto publicada no mural do CT.' : ''}`)
    setCompleted(true)
    setBusy(false)
  }

  return (
    <div className="classes-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}>
      <section aria-labelledby="photo-attendance-title" aria-modal="true" className="classes-modal photo-attendance-modal" role="dialog">
        <header>
          <div><p className="classes-kicker">CHAMADA POR FOTO</p><h3 id="photo-attendance-title">{classItem.nome}</h3></div>
          <button aria-label="Fechar" disabled={busy} onClick={onClose} type="button"><X size={18} /></button>
        </header>
        <p className="attendance-subtitle">A análise e comparação facial ocorrem neste dispositivo. A imagem não é enviada, exceto quando você optar por publicá-la.</p>
        {cameraEnabled ? (
          <div className="photo-live-camera">
            {cameraError ? <p className="classes-error" role="alert">{cameraError}</p> : (
              <>
                <video autoPlay muted playsInline ref={videoRef} />
                <div>
                  <button className="classes-primary-button" disabled={!cameraReady || busy} onClick={() => void capturePhoto()} type="button"><Camera size={14} /> Capturar foto</button>
                  <button className="classes-secondary-button" onClick={() => {
                    resetCamera()
                    setCameraEnabled(false)
                  }} type="button"><CameraOff size={14} /> Desligar câmera</button>
                </div>
              </>
            )}
          </div>
        ) : (
          <button className="classes-secondary-button photo-camera-start" onClick={() => setCameraEnabled(true)} type="button">
            <Camera size={14} /> Capturar pela câmera
          </button>
        )}
        <label className="photo-attendance-file">
          <ImagePlus size={16} />
          <span>{file ? file.name : 'Escolher ou capturar foto da turma'}</span>
          <input accept="image/*" capture="environment" onChange={(event) => void analyzeImage(event)} type="file" />
        </label>
        {busy && <p className="classes-state" role="status">Analisando e salvando…</p>}
        {previewUrl && faces.length > 0 && (
          <div className="photo-attendance-preview">
            <img alt="Prévia local da foto da turma" onLoad={(event) => setDimensions({
              width: event.currentTarget.naturalWidth,
              height: event.currentTarget.naturalHeight,
            })} src={previewUrl} />
            <svg aria-hidden="true" viewBox={`0 0 ${dimensions.width} ${dimensions.height}`} preserveAspectRatio="none">
              {faces.map((face, index) => (
                <g key={`${face.box.x}-${index}`}>
                  <rect fill="none" height={face.box.height} stroke={eligibleStudentIds.has(face.studentId) ? '#10b981' : '#f59e0b'} strokeWidth={4} width={face.box.width} x={face.box.x} y={face.box.y} />
                  <text fill="white" fontSize={Math.max(14, dimensions.width / 60)} x={face.box.x} y={Math.max(18, face.box.y - 5)}>{index + 1}</text>
                </g>
              ))}
            </svg>
          </div>
        )}
        {faces.length > 0 && (
          <ol className="photo-face-list">
            {faces.map((face, index) => {
              const confirmedStudentId = eligibleStudentIds.has(face.studentId) ? face.studentId : ''
              const currentStudent = students.find((student) => student.id === confirmedStudentId)
              return (
                <li key={`${face.box.x}-${index}`}>
                  <strong>Rosto {index + 1}</strong>
                  <select onChange={(event) => chooseStudent(index, event.target.value)} value={confirmedStudentId}>
                    <option value="">Não identificado — selecionar aluno</option>
                    {students.map((student) => (
                      <option disabled={selectedIds.has(student.id) && student.id !== confirmedStudentId} key={student.id} value={student.id}>
                        {student.nome}
                      </option>
                    ))}
                  </select>
                  <small>
                    {currentStudent
                      ? `${currentStudent.nome} · ${face.confidence === null ? 'seleção manual' : `${Math.round(face.confidence * 100)}% de confiança`}`
                      : 'Selecione manualmente ou deixe sem identificação.'}
                  </small>
                </li>
              )
            })}
          </ol>
        )}
        {faces.length > 0 && (
          <label className="photo-publish-consent">
            <input checked={publishToWall} onChange={(event) => {
              setPublishToWall(event.target.checked)
              setPublicationConsentConfirmed(false)
            }} type="checkbox" />
            Publicar também no mural de Novidades do CT
          </label>
        )}
        {publishToWall && (
          <div className="photo-publish-confirmation">
            <p className="photo-publish-warning">Todos os rostos detectados precisam ser identificados, e os alunos selecionados devem ter consentimento de imagem registrado.</p>
            <label><input checked={publicationConsentConfirmed} onChange={(event) => setPublicationConsentConfirmed(event.target.checked)} type="checkbox" /> Confirmo que todas as pessoas visíveis na foto autorizaram a publicação.</label>
          </div>
        )}
        {error && <p className="classes-error" role="alert">{error}</p>}
        {notice && <p className="photo-attendance-notice" role="status"><ScanFace size={14} />{notice}</p>}
        <footer>
          <button className="classes-secondary-button" disabled={busy} onClick={onClose} type="button">{completed ? 'Concluir' : 'Cancelar'}</button>
          <button className="classes-primary-button" disabled={busy || completed || faces.length === 0} onClick={() => void confirmAttendance()} type="button">
            <Check size={14} /> {busy ? 'Salvando…' : completed ? 'Chamada registrada' : 'Confirmar chamada'}
          </button>
        </footer>
      </section>
    </div>
  )
}
