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
          setError(cameraError instanceof Error
            ? cameraError.message
            : 'Não foi possível acessar a câmera.')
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
