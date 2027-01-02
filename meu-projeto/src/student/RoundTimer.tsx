import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  ArrowLeft,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import { useStudentData } from './StudentData'

type Phase = 'work' | 'rest'
type TimerStatus = 'idle' | 'running' | 'paused' | 'finished'
type SoundMode = 'muted' | 'gong' | 'voice' | 'both'
type Modality = 'Muay Thai' | 'Kickboxing' | 'Boxe' | 'Jiu-Jitsu' | 'MMA'
type Level = 'Iniciante' | 'Amador' | 'Avançado'
type VoiceInterval = 5 | 8 | 10

type TimerSnapshot = {
  status: TimerStatus
  phase: Phase
  round: number
  remaining: number
  elapsed: number
  completedRounds: number
  rounds: number
  workSeconds: number
  restSeconds: number
  modality: Modality
  level: Level
}

type WorkoutSummary = {
  id: string
  rounds: number
  durationMinutes: number
  durationSeconds: number
  modality: Modality
  level: Level
  saved: 'saving' | 'saved' | 'failed'
  error?: string
}

type RoundTimerContextValue = {
  timer: TimerSnapshot
  rounds: number
  workSeconds: number
  restSeconds: number
  modality: Modality
  level: Level
  soundMode: SoundMode
  sequencesEnabled: boolean
  voiceInterval: VoiceInterval
  sequenceText: string
  summary: WorkoutSummary | null
  feedbackError: string | null
  setRounds: (value: number) => void
  setWorkSeconds: (value: number) => void
  setRestSeconds: (value: number) => void
  setModality: (value: Modality) => void
  setLevel: (value: Level) => void
  setSoundMode: (value: SoundMode) => void
  setSequencesEnabled: (value: boolean) => void
  setVoiceInterval: (value: VoiceInterval) => void
  applyPreset: (preset: 'sparring' | 'bag' | 'amateur') => void
  start: () => void
  testAudio: () => void
  pause: () => void
  reset: () => void
  finish: () => void
  retrySave: () => Promise<void>
  closeSummary: () => void
}

const initialTimer: TimerSnapshot = {
  status: 'idle',
  phase: 'work',
  round: 1,
  remaining: 180,
  elapsed: 0,
  completedRounds: 0,
  rounds: 5,
  workSeconds: 180,
  restSeconds: 60,
  modality: 'Muay Thai',
  level: 'Amador',
}

const techniques: Record<Modality, string[]> = {
  'Muay Thai': [
    'Jab', 'Direto', 'Cruzado', 'Uppercut', 'Chute baixo (low kick)',
    'Chute médio', 'Chute alto', 'Joelhada', 'Cotovelada', 'Push kick (teep)', 'Clinch',
  ],
  Kickboxing: [
    'Jab', 'Direto', 'Cruzado', 'Uppercut', 'Low kick', 'High kick',
    'Chute frontal', 'Joelhada frontal', 'Joelhada voadora', 'Esquiva',
  ],
  Boxe: [
    'Jab', 'Direto', 'Cruzado', 'Uppercut', 'Esquiva', 'Pêndulo',
    'Passo atrás', 'Sequência jab-direto',
  ],
  'Jiu-Jitsu': [
    'Double leg', 'Single leg', 'Sprawl', 'Raspagem', 'Passagem de guarda',
    'Montada', 'Armlock', 'Triângulo',
  ],
  MMA: [
    'Jab', 'Direto', 'Cruzado', 'Low kick', 'Joelhada', 'Double leg',
    'Single leg', 'Sprawl', 'Raspagem', 'Passagem de guarda', 'Montada',
    'Armlock', 'Triângulo', 'Ground and pound',
  ],
}

const modalities: Modality[] = ['Muay Thai', 'Kickboxing', 'Boxe', 'Jiu-Jitsu', 'MMA']
const levels: Level[] = ['Iniciante', 'Amador', 'Avançado']

function normalizeModality(value: string): Modality | null {
  const normalized = value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR')
  if (normalized.includes('muay')) return 'Muay Thai'
  if (normalized.includes('kickboxing') || normalized === 'k1' || normalized.includes('k-1')) return 'Kickboxing'
  if (normalized.includes('boxe') || normalized.includes('boxing')) return 'Boxe'
  if (normalized.includes('jiu') || normalized.includes('grappling')) return 'Jiu-Jitsu'
  if (normalized.includes('mma')) return 'MMA'
  return null
}

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function randomSequence(modality: Modality, level: Level) {
  const available = [...techniques[modality]]
  const count = level === 'Iniciante' ? 2 : level === 'Amador' ? 3 : 4
  const selected: string[] = []
  while (selected.length < Math.min(count, available.length)) {
    const index = Math.floor(Math.random() * available.length)
    selected.push(available.splice(index, 1)[0])
  }
  return selected.join(', ')
}

const RoundTimerContext = createContext<RoundTimerContextValue | null>(null)

export function RoundTimerProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const { student } = useStudentData()
  const [timer, setTimer] = useState(initialTimer)
  const timerRef = useRef(timer)
  const [rounds, setRounds] = useState(5)
  const [workSeconds, setWorkSeconds] = useState(180)
  const [restSeconds, setRestSeconds] = useState(60)
  const [modality, setModality] = useState<Modality>('Muay Thai')
  const [level, setLevel] = useState<Level>('Amador')
  const [soundMode, setSoundMode] = useState<SoundMode>('both')
  const [sequencesEnabled, setSequencesEnabled] = useState(true)
  const [voiceInterval, setVoiceInterval] = useState<VoiceInterval>(8)
  const [sequenceText, setSequenceText] = useState(() => randomSequence('Muay Thai', 'Amador'))
  const [summary, setSummary] = useState<WorkoutSummary | null>(null)
  const [feedbackError, setFeedbackError] = useState<string | null>(null)
  const audioContext = useRef<AudioContext | null>(null)
  const wakeLock = useRef<WakeLockSentinel | null>(null)
  const phaseEndsAt = useRef<number | null>(null)
  const phaseRemainingMs = useRef<number | null>(null)
  const elapsedMsBase = useRef(0)
  const elapsedSegmentStartedAt = useRef<number | null>(null)
  const phaseSignalPending = useRef(false)
  const tickRef = useRef<(() => void) | null>(null)
  const speechVoice = useRef<SpeechSynthesisVoice | null>(null)
  const sequenceTimeout = useRef<number | null>(null)
  const finishing = useRef(false)
  const levelRef = useRef(level)

  useEffect(() => {
    if (!('speechSynthesis' in window)) return

    const updateVoice = () => {
      const voices = window.speechSynthesis.getVoices()
      speechVoice.current = voices.find((voice) => voice.lang.toLowerCase().startsWith('pt-br'))
        ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('pt'))
        ?? null
    }

    updateVoice()
    window.speechSynthesis.addEventListener('voiceschanged', updateVoice)
    return () => window.speechSynthesis.removeEventListener('voiceschanged', updateVoice)
  }, [])

  useEffect(() => () => {
    if (sequenceTimeout.current !== null) window.clearTimeout(sequenceTimeout.current)
    window.speechSynthesis?.cancel()
  }, [])

  useEffect(() => {
    levelRef.current = level
  }, [level])

  useEffect(() => {
    timerRef.current = timer
  }, [timer])

  useEffect(() => {
    if (!student || timer.status !== 'idle') return
    const matchingModality = normalizeModality(student.modalidade)
    if (matchingModality) {
      setModality(matchingModality)
      setSequenceText(randomSequence(matchingModality, levelRef.current))
    }
  }, [student, timer.status])

  const changeModality = useCallback((value: Modality) => {
    setModality(value)
    setSequenceText(randomSequence(value, level))
  }, [level])

  const changeLevel = useCallback((value: Level) => {
    setLevel(value)
    setSequenceText(randomSequence(modality, value))
  }, [modality])

  const updateTimer = useCallback((next: TimerSnapshot) => {
    timerRef.current = next
    setTimer(next)
  }, [])

  const acquireWakeLock = useCallback(async () => {
    if (document.visibilityState !== 'visible') return
    if (wakeLock.current && !wakeLock.current.released) return

    try {
      const lock = await navigator.wakeLock.request('screen')
      if (timerRef.current.status !== 'running' || document.visibilityState !== 'visible') {
        await lock.release()
        return
      }

      wakeLock.current = lock
      lock.addEventListener('release', () => {
        if (wakeLock.current === lock) wakeLock.current = null
      }, { once: true })
    } catch {
      // Wake Lock is an optional browser capability.
    }
  }, [])

  const releaseWakeLock = useCallback(() => {
    const lock = wakeLock.current
    wakeLock.current = null
    if (lock && !lock.released) void lock.release().catch(() => {})
  }, [])

  const unlockAudio = useCallback(() => {
    try {
      const context = audioContext.current ?? new AudioContext()
      audioContext.current = context
      if (context.state === 'suspended') {
        void context.resume().catch(() => setFeedbackError('O áudio não está disponível neste navegador ou dispositivo.'))
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel()
        const voices = window.speechSynthesis.getVoices()
        speechVoice.current = voices.find((voice) => voice.lang.toLowerCase().startsWith('pt-br'))
          ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('pt'))
          ?? speechVoice.current
        const warmup = new SpeechSynthesisUtterance(' ')
        warmup.lang = 'pt-BR'
        warmup.volume = 0
        window.speechSynthesis.speak(warmup)
        window.speechSynthesis.cancel()
      }
      setFeedbackError(null)
    } catch {
      setFeedbackError('O áudio não está disponível neste navegador ou dispositivo.')
    }
  }, [])

  const playGong = useCallback((count: 1 | 2 | 3, test = false) => {
    if (soundMode === 'muted' || (!test && soundMode === 'voice')) return
    try {
      const context = audioContext.current ?? new AudioContext()
      audioContext.current = context
      if (context.state === 'suspended') {
        void context.resume().catch(() => setFeedbackError('O áudio não está disponível neste navegador ou dispositivo.'))
      }
      setFeedbackError(null)
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(4600, context.currentTime)
      filter.Q.setValueAtTime(0.7, context.currentTime)
      const output = context.createGain()
      output.gain.setValueAtTime(0.58, context.currentTime)
      filter.connect(output)
      output.connect(context.destination)

      for (let index = 0; index < count; index += 1) {
        const startAt = context.currentTime + index * 0.2
        const strike = context.createGain()
        strike.gain.setValueAtTime(0.0001, startAt)
        strike.gain.exponentialRampToValueAtTime(0.34, startAt + 0.005)
        strike.gain.exponentialRampToValueAtTime(0.0001, startAt + 1.5)
        strike.connect(filter)

        const partials = [
          { frequency: 900, gain: 0.72 },
          { frequency: 1890, gain: 0.38 },
          { frequency: 3060, gain: 0.22 },
          { frequency: 4320, gain: 0.11 },
        ]
        partials.forEach(({ frequency, gain: amplitude }, partial) => {
          const oscillator = context.createOscillator()
          const partialGain = context.createGain()
          oscillator.type = 'sine'
          oscillator.frequency.setValueAtTime(frequency * (index % 2 === 0 ? 1 : 1.003), startAt)
          partialGain.gain.setValueAtTime(amplitude / (partial === 0 ? 1 : 1.15), startAt)
          oscillator.connect(partialGain)
          partialGain.connect(strike)
          oscillator.start(startAt)
          oscillator.stop(startAt + 1.55)
        })
      }
    } catch {
      setFeedbackError('O áudio não está disponível neste navegador ou dispositivo.')
    }
  }, [soundMode])

  const speakPhrase = useCallback((phrase: string, test = false) => {
    if (soundMode === 'muted' || (!test && soundMode !== 'voice' && soundMode !== 'both')) return
    if (!('speechSynthesis' in window)) {
      setFeedbackError('A voz não está disponível neste navegador.')
      return
    }
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(phrase)
    utterance.lang = 'pt-BR'
    utterance.rate = 1.02
    const voices = window.speechSynthesis.getVoices()
    speechVoice.current = speechVoice.current
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('pt-br'))
      ?? voices.find((voice) => voice.lang.toLowerCase().startsWith('pt'))
      ?? null
    if (speechVoice.current) utterance.voice = speechVoice.current
    window.speechSynthesis.speak(utterance)
  }, [soundMode])

  const speakSequence = useCallback((delayMs = 0) => {
    if (sequenceTimeout.current !== null) {
      window.clearTimeout(sequenceTimeout.current)
      sequenceTimeout.current = null
    }
    if ((soundMode !== 'voice' && soundMode !== 'both') || !sequencesEnabled) return
    const nextSequence = randomSequence(modality, level)
    setSequenceText(nextSequence)
    if (delayMs > 0) {
      sequenceTimeout.current = window.setTimeout(() => {
        sequenceTimeout.current = null
        speakPhrase(nextSequence)
      }, delayMs)
    } else {
      speakPhrase(nextSequence)
    }
  }, [level, modality, sequencesEnabled, soundMode, speakPhrase])

  const persistSummary = useCallback(async (workout: WorkoutSummary) => {
    if (!student || !profile) {
      setSummary({
        ...workout,
        saved: 'failed',
        error: 'Não encontramos o cadastro do aluno para salvar este treino.',
      })
      return
    }

    setSummary({ ...workout, saved: 'saving', error: undefined })
    const row = {
      id: workout.id,
      ct_id: profile.ct_id,
      aluno_id: student.id,
      modalidade: workout.modality,
      duracao_minutos: workout.durationMinutes,
      rounds_concluidos: workout.rounds,
      nivel_intensidade: workout.level,
      percepcao_esforco: null,
      anotacoes_tecnicas: null,
    }

    try {
      const { error: insertError } = await supabase
        .from('treinos_cronometro')
        .insert(row)

      if (!insertError) {
        setSummary({ ...workout, saved: 'saved' })
        return
      }

      if (insertError.code === '23505') {
        const { data: existing, error: lookupError } = await supabase
          .from('treinos_cronometro')
          .select('id')
          .eq('id', workout.id)
          .maybeSingle()
        if (!lookupError && existing) {
          setSummary({ ...workout, saved: 'saved' })
          return
        }
      }

      setSummary({
        ...workout,
        saved: 'failed',
        error: getErrorMessage(insertError, 'Não foi possível salvar o treino.'),
      })
    } catch (saveError) {
      setSummary({
        ...workout,
        saved: 'failed',
        error: getErrorMessage(saveError, 'Falha de rede ao salvar o treino.'),
      })
    }
  }, [profile, student])

  const finishSnapshot = useCallback(async (snapshot: TimerSnapshot) => {
    if (finishing.current) return
    finishing.current = true
    phaseEndsAt.current = null
    phaseRemainingMs.current = null
    elapsedSegmentStartedAt.current = null
    phaseSignalPending.current = false
    const finalTimer = { ...snapshot, status: 'finished' as const, remaining: 0 }
    updateTimer(finalTimer)
    const workout: WorkoutSummary = {
      id: crypto.randomUUID(),
      rounds: snapshot.completedRounds,
      durationMinutes: Math.max(1, Math.ceil(snapshot.elapsed / 60)),
      durationSeconds: snapshot.elapsed,
      modality: snapshot.modality,
      level: snapshot.level,
      saved: 'saving',
    }
    setSummary(workout)
    await persistSummary(workout)
  }, [persistSummary, updateTimer])

  useEffect(() => {
    if (timer.status !== 'running') return

    const tick = () => {
      const current = timerRef.current
      if (current.status !== 'running') return
      const now = Date.now()
      let deadline = phaseEndsAt.current
      if (deadline === null) return

      const elapsedAt = (timestamp: number) => {
        const segmentStart = elapsedSegmentStartedAt.current
        const segmentElapsed = segmentStart === null ? 0 : Math.max(0, timestamp - segmentStart)
        return Math.floor((elapsedMsBase.current + segmentElapsed) / 1000)
      }

      let next = current
      let crossedPhases = 0
      while (deadline <= now) {
        crossedPhases += 1
        if (next.phase === 'work') {
          const completedRounds = next.completedRounds + 1
          if (completedRounds >= next.rounds) {
            if (document.visibilityState === 'visible') playGong(1)
            void finishSnapshot({
              ...next,
              elapsed: elapsedAt(deadline),
              completedRounds,
            })
            return
          }

          if (next.restSeconds === 0) {
            next = {
              ...next,
              phase: 'work',
              round: next.round + 1,
              remaining: next.workSeconds,
              completedRounds,
            }
            deadline += next.workSeconds * 1000
          } else {
            next = {
              ...next,
              phase: 'rest',
              remaining: next.restSeconds,
              completedRounds,
            }
            deadline += next.restSeconds * 1000
          }
        } else {
          next = {
            ...next,
            phase: 'work',
            round: next.round + 1,
            remaining: next.workSeconds,
          }
          deadline += next.workSeconds * 1000
        }
      }

      phaseEndsAt.current = deadline
      phaseRemainingMs.current = Math.max(0, deadline - now)
      const remaining = Math.max(0, Math.ceil(phaseRemainingMs.current / 1000))
      const elapsed = elapsedAt(now)
      const visible = document.visibilityState === 'visible'
      const hadPendingSignal = phaseSignalPending.current

      if (crossedPhases > 0) {
        if (visible) {
          playGong(1)
          phaseSignalPending.current = false
          if (next.phase === 'work') speakSequence()
        } else {
          phaseSignalPending.current = true
        }
      } else if (visible && hadPendingSignal) {
        phaseSignalPending.current = false
        playGong(1)
        if (current.phase === 'work') speakSequence()
      } else if (
        current.phase === 'work'
        && current.remaining > 10
        && remaining <= 10
      ) {
        playGong(1)
      }

      if (
        crossedPhases === 0
        && !hadPendingSignal
        && current.phase === 'work'
        && Math.floor((current.workSeconds - remaining) / voiceInterval)
          > Math.floor((current.workSeconds - current.remaining) / voiceInterval)
      ) {
        speakSequence()
      }

      updateTimer({ ...next, remaining, elapsed })
    }

    tickRef.current = tick
    const intervalId = window.setInterval(tick, 1000)

    return () => {
      window.clearInterval(intervalId)
      if (tickRef.current === tick) tickRef.current = null
    }
  }, [finishSnapshot, playGong, speakSequence, timer.status, updateTimer, voiceInterval])

  useEffect(() => {
    if (timer.status === 'running') {
      void acquireWakeLock()
    } else {
      releaseWakeLock()
    }
    return releaseWakeLock
  }, [acquireWakeLock, releaseWakeLock, timer.status])

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') {
        releaseWakeLock()
        return
      }

      if (audioContext.current?.state === 'suspended') {
        void audioContext.current.resume().catch(() => {
          setFeedbackError('O áudio não está disponível neste navegador ou dispositivo.')
        })
      }
      if (timerRef.current.status === 'running') {
        void acquireWakeLock()
        tickRef.current?.()
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [acquireWakeLock, releaseWakeLock])

  const start = useCallback(() => {
    unlockAudio()
    const current = timerRef.current
    if (current.status === 'paused') {
      const now = Date.now()
      const remainingMs = phaseRemainingMs.current ?? current.remaining * 1000
      phaseRemainingMs.current = remainingMs
      phaseEndsAt.current = now + remainingMs
      elapsedSegmentStartedAt.current = now
      updateTimer({ ...current, status: 'running' })
      return
    }

    finishing.current = false
    setSummary(null)
    const now = Date.now()
    phaseRemainingMs.current = workSeconds * 1000
    phaseEndsAt.current = now + workSeconds * 1000
    elapsedMsBase.current = 0
    elapsedSegmentStartedAt.current = now
    phaseSignalPending.current = false
    const next: TimerSnapshot = {
      status: 'running',
      phase: 'work',
      round: 1,
      remaining: workSeconds,
      elapsed: 0,
      completedRounds: 0,
      rounds,
      workSeconds,
      restSeconds,
      modality,
      level,
    }
    updateTimer(next)
    playGong(1)
    speakSequence(500)
  }, [level, modality, playGong, restSeconds, rounds, speakSequence, unlockAudio, updateTimer, workSeconds])

  const testAudio = useCallback(() => {
    unlockAudio()
    playGong(1, true)
    speakPhrase('Jab, direto', true)
  }, [playGong, speakPhrase, unlockAudio])

  const pause = useCallback(() => {
    tickRef.current?.()
    const current = timerRef.current
    if (current.status === 'running') {
      if (sequenceTimeout.current !== null) {
        window.clearTimeout(sequenceTimeout.current)
        sequenceTimeout.current = null
      }
      const now = Date.now()
      const segmentStart = elapsedSegmentStartedAt.current
      if (segmentStart !== null) {
        elapsedMsBase.current += Math.max(0, now - segmentStart)
      }
      elapsedSegmentStartedAt.current = null
      const deadline = phaseEndsAt.current
      const remainingMs = deadline === null
        ? phaseRemainingMs.current ?? current.remaining * 1000
        : Math.max(0, deadline - now)
      phaseRemainingMs.current = remainingMs
      const remaining = Math.max(0, Math.ceil(remainingMs / 1000))
      phaseEndsAt.current = null
      updateTimer({
        ...current,
        status: 'paused',
        remaining,
        elapsed: Math.floor(elapsedMsBase.current / 1000),
      })
    }
  }, [updateTimer])

  const reset = useCallback(() => {
    finishing.current = false
    if (sequenceTimeout.current !== null) {
      window.clearTimeout(sequenceTimeout.current)
      sequenceTimeout.current = null
    }
    phaseEndsAt.current = null
    phaseRemainingMs.current = null
    elapsedMsBase.current = 0
    elapsedSegmentStartedAt.current = null
    phaseSignalPending.current = false
    window.speechSynthesis?.cancel()
    setSummary(null)
    updateTimer({
      ...initialTimer,
      rounds,
      workSeconds,
      restSeconds,
      remaining: workSeconds,
      modality,
      level,
    })
  }, [level, modality, restSeconds, rounds, updateTimer, workSeconds])

  const finish = useCallback(() => {
    const current = timerRef.current
    if (current.status !== 'running' && current.status !== 'paused') return
    const segmentStart = elapsedSegmentStartedAt.current
    const elapsed = Math.floor((
      elapsedMsBase.current
      + (segmentStart === null ? 0 : Math.max(0, Date.now() - segmentStart))
    ) / 1000)
    if (elapsed < 1) return
    playGong(3)
    void finishSnapshot({ ...current, elapsed })
  }, [finishSnapshot, playGong])

  const applyPreset = useCallback((preset: 'sparring' | 'bag' | 'amateur') => {
    if (preset === 'sparring') {
      setWorkSeconds(180)
      setRestSeconds(60)
      setRounds(5)
      changeLevel('Amador')
    } else if (preset === 'bag') {
      setWorkSeconds(120)
      setRestSeconds(30)
      setRounds(5)
      changeLevel('Iniciante')
    } else {
      setWorkSeconds(180)
      setRestSeconds(60)
      setRounds(3)
      changeLevel('Amador')
    }
  }, [changeLevel])

  const closeSummary = useCallback(() => setSummary(null), [])

  const value = useMemo<RoundTimerContextValue>(() => ({
    timer,
    rounds,
    workSeconds,
    restSeconds,
    modality,
    level,
    soundMode,
    sequencesEnabled,
    voiceInterval,
    sequenceText,
    summary,
    feedbackError,
    setRounds,
    setWorkSeconds,
    setRestSeconds,
    setModality: changeModality,
    setLevel: changeLevel,
    setSoundMode,
    setSequencesEnabled,
    setVoiceInterval,
    applyPreset,
    start,
    testAudio,
    pause,
    reset,
    finish,
    retrySave: async () => {
      if (summary) await persistSummary(summary)
    },
    closeSummary,
  }), [
    timer, rounds, workSeconds, restSeconds, modality, level, soundMode,
    sequencesEnabled, voiceInterval, sequenceText, summary, applyPreset,
    feedbackError,
    start, testAudio, pause, reset, finish, persistSummary, closeSummary,
    changeModality, changeLevel,
  ])

  return (
    <RoundTimerContext.Provider value={value}>
      {children}
    </RoundTimerContext.Provider>
  )
}

export function useRoundTimer() {
  const context = useContext(RoundTimerContext)
  if (!context) throw new Error('useRoundTimer deve ser usado dentro de RoundTimerProvider.')
  return context
}

function Stepper({
  label,
  value,
  displayValue,
  disabled,
  onDecrease,
  onIncrease,
}: {
  label: string
  value: number
  displayValue: string
  disabled: boolean
  onDecrease: () => void
  onIncrease: () => void
}) {
  return (
    <div className="timer-stepper">
      <span>{label}</span>
      <strong>{displayValue}</strong>
      <div>
        <button aria-label={`Diminuir ${label}`} disabled={disabled || value <= 1} onClick={onDecrease} type="button">
          <Minus size={13} />
        </button>
        <button aria-label={`Aumentar ${label}`} disabled={disabled} onClick={onIncrease} type="button">
          <Plus size={13} />
        </button>
      </div>
    </div>
  )
}

export function RoundTimerPage() {
  const timer = useRoundTimer()
  const locked = timer.timer.status === 'running' || timer.timer.status === 'paused'
  const phaseLabel = timer.timer.phase === 'work' ? 'LUTANDO' : 'DESCANSO'
  const isCountdown = timer.timer.phase === 'work' && timer.timer.remaining <= 10 && locked

  return (
    <div className="student-page timer-page">
      <header className="timer-page-header">
        <NavLink aria-label="Voltar ao início" className="icon-button" to="/aluno">
          <ArrowLeft size={18} />
        </NavLink>
        <div><p className="eyebrow">Treino por rounds</p><h1>Cronômetro</h1></div>
        <span className="timer-header-spacer" />
      </header>

      <section
        aria-label={`Round ${timer.timer.round} de ${timer.timer.rounds}, ${phaseLabel.toLocaleLowerCase('pt-BR')}, ${formatTime(timer.timer.remaining)}`}
        className={`timer-dial${isCountdown ? ' is-countdown' : ''}${timer.timer.phase === 'rest' ? ' is-rest' : ''}`}
        role="timer"
      >
        <div className="timer-dial-inner">
          <span className="round-counter">
            ROUND {String(timer.timer.round).padStart(2, '0')} / {String(timer.timer.rounds).padStart(2, '0')}
          </span>
          <strong>{formatTime(timer.timer.remaining)}</strong>
          <span className="round-phase">{phaseLabel}</span>
        </div>
      </section>

      <div className="timer-presets">
        <button disabled={locked} onClick={() => timer.applyPreset('sparring')} type="button">
          Sparring <span>3m / 1m</span>
        </button>
        <button disabled={locked} onClick={() => timer.applyPreset('bag')} type="button">
          Saco rápido <span>2m / 30s</span>
        </button>
        <button disabled={locked} onClick={() => timer.applyPreset('amateur')} type="button">
          Amador <span>3m / 1m</span>
        </button>
      </div>

      <section className="panel sequence-panel">
        <div className="sequence-heading">
          <div>
            <p className="eyebrow">Treino inteligente</p>
            <h2>Sequências combinadas</h2>
          </div>
          <button
            aria-checked={timer.sequencesEnabled}
            aria-label="Ativar sequências combinadas"
            className={`toggle-switch${timer.sequencesEnabled ? ' is-on' : ''}`}
            onClick={() => timer.setSequencesEnabled(!timer.sequencesEnabled)}
            role="switch"
            type="button"
          >
            <span />
          </button>
        </div>
        <label className="timer-select-label">
          Modalidade
          <select
            disabled={locked}
            onChange={(event) => timer.setModality(event.target.value as Modality)}
            value={timer.modality}
          >
            {modalities.map((item) => <option key={item} value={item}>{item}</option>)}
          </select>
        </label>
        <div className="choice-row" aria-label="Nível de treino">
          {levels.map((item) => (
            <button
              aria-pressed={timer.level === item}
              className={timer.level === item ? 'is-selected' : ''}
              disabled={locked}
              key={item}
              onClick={() => timer.setLevel(item)}
              type="button"
            >
              {item}
            </button>
          ))}
        </div>
        <div aria-live="polite" className={`sequence-callout${timer.sequencesEnabled ? ' is-active' : ''}`}>
          {timer.sequenceText}
        </div>
        {timer.sequencesEnabled && (
          <label className="voice-interval-select">
            Nova sequência a cada
            <select
              onChange={(event) => timer.setVoiceInterval(Number(event.target.value) as VoiceInterval)}
              value={timer.voiceInterval}
            >
              <option value={5}>5 segundos</option>
              <option value={8}>8 segundos</option>
              <option value={10}>10 segundos</option>
            </select>
          </label>
        )}
      </section>

      <section className="timer-controls">
        <Stepper
          disabled={locked}
          displayValue={String(timer.rounds).padStart(2, '0')}
          label="Rounds"
          onDecrease={() => timer.setRounds(Math.max(1, timer.rounds - 1))}
          onIncrease={() => timer.setRounds(Math.min(12, timer.rounds + 1))}
          value={timer.rounds}
        />
        <Stepper
          disabled={locked}
          displayValue={formatTime(timer.workSeconds)}
          label="Tempo"
          onDecrease={() => timer.setWorkSeconds(Math.max(30, timer.workSeconds - 30))}
          onIncrease={() => timer.setWorkSeconds(Math.min(600, timer.workSeconds + 30))}
          value={timer.workSeconds}
        />
        <Stepper
          disabled={locked}
          displayValue={formatTime(timer.restSeconds)}
          label="Descanso"
          onDecrease={() => timer.setRestSeconds(Math.max(0, timer.restSeconds - 15))}
          onIncrease={() => timer.setRestSeconds(Math.min(180, timer.restSeconds + 15))}
          value={timer.restSeconds}
        />
      </section>

      <section className="timer-audio-row">
        <span><Volume2 size={16} /> Áudio</span>
        <div className="audio-modes" role="group" aria-label="Modo de áudio">
          <button
            aria-pressed={timer.soundMode === 'muted'}
            className={timer.soundMode === 'muted' ? 'is-selected' : ''}
            onClick={() => timer.setSoundMode('muted')}
            type="button"
          >
            <VolumeX size={14} /> Mutado
          </button>
          <button
            aria-pressed={timer.soundMode === 'gong'}
            className={timer.soundMode === 'gong' ? 'is-selected' : ''}
            onClick={() => timer.setSoundMode('gong')}
            type="button"
          >
            Gongo
          </button>
          <button
            aria-pressed={timer.soundMode === 'voice'}
            className={timer.soundMode === 'voice' ? 'is-selected' : ''}
            onClick={() => timer.setSoundMode('voice')}
            type="button"
          >
            <Volume2 size={14} /> Voz
          </button>
          <button
            aria-pressed={timer.soundMode === 'both'}
            className={timer.soundMode === 'both' ? 'is-selected' : ''}
            onClick={() => timer.setSoundMode('both')}
            type="button"
          >
            Gongo + voz
          </button>
        </div>
        <button className="timer-audio-test" onClick={timer.testAudio} type="button">Testar áudio</button>
      </section>
      {timer.feedbackError && (
        <p className="timer-feedback-error" role="status">{timer.feedbackError}</p>
      )}

      <div className="timer-action-row">
        <button
          aria-label="Reiniciar cronômetro"
          className="timer-reset-button"
          disabled={timer.timer.status === 'idle'}
          onClick={timer.reset}
          type="button"
        >
          <RotateCcw size={17} />
        </button>
        {timer.timer.status === 'running' ? (
          <button className="timer-main-button" onClick={timer.pause} type="button">
            <Pause size={17} fill="currentColor" /> Pausar
          </button>
        ) : timer.timer.status === 'paused' ? (
          <button className="timer-main-button" onClick={timer.start} type="button">
            <Play size={17} fill="currentColor" /> Continuar
          </button>
        ) : (
          <button className="timer-main-button" onClick={timer.start} type="button">
            <Play size={17} fill="currentColor" /> Iniciar round
          </button>
        )}
      </div>
      {locked && timer.timer.elapsed > 0 && (
        <button className="finish-workout-link" onClick={timer.finish} type="button">
          Finalizar treino agora
        </button>
      )}

      {timer.summary && (
        <div className="modal-backdrop" role="presentation">
          <section aria-labelledby="workout-summary-title" aria-modal="true" className="summary-modal" role="dialog">
            <button aria-label="Fechar resumo" className="modal-close" onClick={timer.closeSummary} type="button">
              <X size={18} />
            </button>
            <div className="summary-badge"><Play size={20} fill="currentColor" /></div>
            <p className="eyebrow">Treino finalizado</p>
            <h2 id="workout-summary-title">Bom trabalho, atleta.</h2>
            <p className="summary-subtitle">{timer.summary.modality} · {timer.summary.level}</p>
            <div className="summary-stats">
              <div><strong>{timer.summary.rounds}</strong><span>rounds concluídos</span></div>
              <div><strong>{timer.summary.durationMinutes} min</strong><span>tempo total</span></div>
            </div>
            {timer.summary.saved === 'saving' && <p className="save-status">Salvando seu treino…</p>}
            {timer.summary.saved === 'saved' && <p className="save-status is-saved">Treino salvo no seu histórico.</p>}
            {timer.summary.saved === 'failed' && (
              <div className="save-error" role="alert">
                <p>Não foi possível salvar: {timer.summary.error}</p>
                <button className="text-button" onClick={() => void timer.retrySave()} type="button">
                  Tentar salvar novamente
                </button>
              </div>
            )}
            <NavLink className="primary-button summary-button" onClick={timer.closeSummary} to="/aluno">
              Voltar ao início
            </NavLink>
          </section>
        </div>
      )}
    </div>
  )
}
