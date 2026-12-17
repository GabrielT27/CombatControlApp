import { useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, ScanFace } from 'lucide-react'
import { descriptorToVector, detectFaceDescriptors } from '../lib/faceRecognition'
import { useFaceCamera } from '../hooks/useFaceCamera'
import './FaceCapture.css'

export function FaceCapture({
  onCaptured,
}: {
  onCaptured: (vector: string) => void
}) {
  const [cameraEnabled, setCameraEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [faceDetected, setFaceDetected] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const { videoRef, ready, error, reset } = useFaceCamera(cameraEnabled)
  const scanInProgress = useRef(false)

  useEffect(() => {
    if (!ready || busy || !videoRef.current) return
    let active = true
    let scanFailed = false
    async function scan() {
      if (scanInProgress.current || !videoRef.current) return
      scanInProgress.current = true
      try {
        const detections = await detectFaceDescriptors(videoRef.current)
        if (active) {
          setFaceDetected(detections.length === 1)
          setMessage(detections.length === 1
            ? 'Rosto enquadrado. Mantenha-se parado para capturar.'
            : detections.length > 1
              ? 'Mais de um rosto no enquadramento.'
              : 'Posicione o rosto dentro da marcação.')
        }
      } catch (scanError) {
        scanFailed = true
        if (active) setMessage(scanError instanceof Error
          ? scanError.message
          : 'Não foi possível carregar o modelo facial local.')
      } finally {
        scanInProgress.current = false
      }
    }
    const intervalId = window.setInterval(() => {
      if (!scanFailed) void scan()
    }, 800)
    void scan()
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [busy, ready, videoRef])

  async function capture() {
    if (!videoRef.current || !ready || busy) return
    setBusy(true)
    setMessage(null)
    try {
      const detections = await detectFaceDescriptors(videoRef.current)
      if (detections.length !== 1) {
        setMessage(detections.length === 0
          ? 'Nenhum rosto detectado. Ajuste o enquadramento e tente novamente.'
          : 'Mais de um rosto foi detectado. Deixe apenas o aluno diante da câmera.')
        return
      }
      onCaptured(descriptorToVector(detections[0].descriptor))
      setMessage('Vetor facial capturado localmente e pronto para salvar.')
    } catch (captureError) {
      setMessage(captureError instanceof Error
        ? captureError.message
        : 'Não foi possível processar a captura facial.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="face-capture">
      {cameraEnabled ? (
        <>
          <div className="face-capture-preview">
            <video aria-label="Prévia local da câmera para captura facial" autoPlay muted playsInline ref={videoRef} />
            <span className={faceDetected ? 'face-capture-frame is-ready' : 'face-capture-frame'} />
          </div>
          <div className="face-capture-actions">
            <button aria-label="Capturar vetor facial" disabled={!ready || !faceDetected || busy} onClick={() => void capture()} type="button">
              <ScanFace size={15} /> {busy ? 'Analisando…' : 'Capturar vetor'}
            </button>
            <button aria-label="Desligar câmera de captura facial" className="face-capture-secondary" onClick={() => {
              reset()
              setFaceDetected(false)
              setCameraEnabled(false)
            }} type="button">
              <CameraOff size={15} /> Desligar câmera
            </button>
          </div>
        </>
      ) : (
        <button aria-label="Abrir câmera após consentimento biométrico" className="face-capture-start" onClick={() => {
          setFaceDetected(false)
          setCameraEnabled(true)
        }} type="button">
          <Camera size={15} /> Abrir câmera para cadastro facial
        </button>
      )}
      {error && <p className="face-capture-message is-error" role="alert">{error}</p>}
      {message && <p className="face-capture-message" role="status">{message}</p>}
    </div>
  )
}
