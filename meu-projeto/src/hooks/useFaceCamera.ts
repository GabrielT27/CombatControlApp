import { useEffect, useRef, useState } from 'react'

export function useFaceCamera(enabled: boolean) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled) return

    let active = true
    let stream: MediaStream | null = null
    const video = videoRef.current

    async function startCamera() {
      try {
        if (!window.isSecureContext) {
          throw new Error('A câmera exige uma conexão segura (HTTPS) ou acesso local em localhost.')
        }
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Este navegador não oferece suporte ao acesso à câmera.')
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: 'user' },
        })
        if (!active) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        if (!video) throw new Error('A câmera não pôde ser inicializada.')
        video.srcObject = stream
        await video.play()
        if (active) setReady(true)
      } catch (cameraError) {
        if (active) {
          if (cameraError instanceof Error && cameraError.message.startsWith('A câmera exige')) {
            setError(cameraError.message)
          } else if (cameraError instanceof Error && cameraError.message.startsWith('Este navegador')) {
            setError(cameraError.message)
          } else if (cameraError instanceof DOMException && cameraError.name === 'NotAllowedError') {
            setError('A permissão da câmera foi negada. Autorize o acesso nas configurações do navegador e tente novamente.')
          } else if (cameraError instanceof DOMException && cameraError.name === 'NotFoundError') {
            setError('Nenhuma câmera foi encontrada neste dispositivo.')
          } else if (cameraError instanceof DOMException && cameraError.name === 'NotReadableError') {
            setError('A câmera está em uso por outro aplicativo. Feche-o e tente novamente.')
          } else {
            setError('Não foi possível iniciar a câmera. Verifique a permissão e tente novamente.')
          }
        }
      }
    }

    void startCamera()
    return () => {
      active = false
      stream?.getTracks().forEach((track) => track.stop())
      if (video) video.srcObject = null
    }
  }, [enabled])

  function reset() {
    setReady(false)
    setError(null)
  }

  return { videoRef, ready: enabled && ready, error, reset }
}
