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
import { supabase } from '../lib/supabase'
import { useStudentData } from './StudentData'

type Phase = 'work' | 'rest'
type TimerStatus = 'idle' | 'running' | 'paused' | 'finished'
type SoundMode = 'muted' | 'gong' | 'voice'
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

const sequences: Record<Modality, Record<Level, string[]>> = {
  'Muay Thai': {
    Iniciante: ['Jab, direto e defesa alta', 'Jab, direto, teep frontal', 'Direto, gancho e saída lateral'],
    Amador: ['Jab, direto, low kick e saída', 'Cruzado, gancho, joelhada e clinch', 'Teep, direto, cruzado e chute médio'],
    Avançado: ['Finta de jab, direto, cotovelo e joelhada', 'Bloqueio, cruzado, low kick e clinch', 'Esquiva, gancho, cotovelo giratório e saída'],
  },
  Kickboxing: {
    Iniciante: ['Jab, direto e guarda alta', 'Jab, direto e chute frontal', 'Direto, cruzado e passo para trás'],
    Amador: ['Jab, direto, low kick e saída', 'Cruzado, gancho, chute médio', 'Jab, direto, joelhada e reposiciona'],
    Avançado: ['Finta, direto, chute alto e saída', 'Esquiva, cruzado, gancho e low kick', 'Jab, cotovelo, joelhada e chute médio'],
  },
  Boxe: {
    Iniciante: ['Jab, direto e volta à guarda', 'Jab duplo, direto e deslocamento', 'Direto, cruzado e esquiva'],
    Amador: ['Jab, direto, gancho e sai do eixo', 'Jab duplo, cruzado, direto', 'Esquiva, direto, gancho no corpo'],
    Avançado: ['Finta de jab, direto, cruzado e pivô', 'Esquiva curta, uppercut, gancho e saída', 'Jab no corpo, direto na cabeça, pivô'],
  },
  'Jiu-Jitsu': {
    Iniciante: ['Postura na guarda, abre e estabiliza', 'Reposição de guarda, joelho por dentro', 'Pegada, raspagem tesoura e estabilização'],
    Amador: ['Guarda fechada, raspagem e passagem', 'Meia-guarda, underhook, queda e controle', 'Knee cut, estabiliza cem quilos e monta'],
    Avançado: ['Retenção de guarda, inversão e raspagem', 'Leg drag, controle lateral e transição', 'Single leg X, raspagem e controle das costas'],
  },
  MMA: {
    Iniciante: ['Jab, direto, defesa de queda e saída', 'Direto, chute frontal e reposiciona', 'Jab, cruzado, sprawl e volta à base'],
    Amador: ['Jab, direto, low kick e sprawl', 'Cruzado, joelhada, clinch e queda', 'Defesa de queda, saída lateral e combinação'],
    Avançado: ['Finta, direto, chute médio e entrada de queda', 'Cotovelo, joelhada, queda e controle', 'Sprawl, cruzado, clinch e transição de solo'],
  },
}

const modalities: Modality[] = ['Muay Thai', 'Kickboxing', 'Boxe', 'Jiu-Jitsu', 'MMA']
const levels: Level[] = ['Iniciante', 'Amador', 'Avançado']

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function randomSequence(modality: Modality, level: Level) {
  const choices = sequences[modality][level]
  return choices[Math.floor(Math.random() * choices.length)]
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
  const [soundMode, setSoundMode] = useState<SoundMode>('gong')
  const [sequencesEnabled, setSequencesEnabled] = useState(false)
  const [voiceInterval, setVoiceInterval] = useState<VoiceInterval>(8)
  const [sequenceText, setSequenceText] = useState(() => randomSequence('Muay Thai', 'Amador'))
  const [summary, setSummary] = useState<WorkoutSummary | null>(null)
  const [feedbackError, setFeedbackError] = useState<string | null>(null)
  const audioContext = useRef<AudioContext | null>(null)
  const finishing = useRef(false)

  useEffect(() => {
    timerRef.current = timer
  }, [timer])

  useEffect(() => {
    if (!student || timer.status !== 'idle') return
    const matchingModality = modalities.find(
      (option) => option.toLocaleLowerCase('pt-BR') === student.modalidade.toLocaleLowerCase('pt-BR'),
    )
    if (matchingModality) setModality(matchingModality)
  }, [student, timer.status])

  const updateTimer = useCallback((next: TimerSnapshot) => {
    timerRef.current = next
    setTimer(next)
  }, [])

  const playGong = useCallback((count: 1 | 2 | 3) => {
    if (soundMode === 'muted') return
    try {
      const context = audioContext.current ?? new AudioContext()
      audioContext.current = context
      void context.resume()
      setFeedbackError(null)
      for (let index = 0; index < count; index += 1) {
        const startAt = context.currentTime + index * 0.19
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = 'sine'
        oscillator.frequency.setValueAtTime(index % 2 === 0 ? 880 : 740, startAt)
        gain.gain.setValueAtTime(0.0001, startAt)
        gain.gain.exponentialRampToValueAtTime(0.24, startAt + 0.025)
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.72)
        oscillator.connect(gain)
        gain.connect(context.destination)
        oscillator.start(startAt)
        oscillator.stop(startAt + 0.74)
      }
    } catch {
      setFeedbackError('O áudio não está disponível neste navegador ou dispositivo.')
    }
  }, [soundMode])

  const speakSequence = useCallback(() => {
    if (soundMode !== 'voice' || !sequencesEnabled) return
    if (!('speechSynthesis' in window)) {
      setFeedbackError('A voz não está disponível neste navegador.')
      return
    }
    const nextSequence = randomSequence(modality, level)
    setSequenceText(nextSequence)
    window.speechSynthesis.cancel()
    const utterance = new SpeechSynthesisUtterance(nextSequence)
    utterance.lang = 'pt-BR'
    utterance.rate = 1.02
    window.speechSynthesis.speak(utterance)
  }, [level, modality, sequencesEnabled, soundMode])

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
        error: insertError.message,
      })
    } catch (saveError) {
      setSummary({
        ...workout,
        saved: 'failed',
        error: saveError instanceof Error ? saveError.message : 'Falha de rede ao salvar o treino.',
      })
    }
  }, [profile, student])

  const finishSnapshot = useCallback(async (snapshot: TimerSnapshot) => {
    if (finishing.current) return
    finishing.current = true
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

    const intervalId = window.setInterval(() => {
      const current = timerRef.current
      if (current.status !== 'running') return
      const elapsed = current.elapsed + 1

      if (current.remaining > 1) {
        const next = { ...current, remaining: current.remaining - 1, elapsed }
        updateTimer(next)

        if (current.phase === 'work' && current.remaining === 11) playGong(2)
        if (
          current.phase === 'work'
          && current.remaining > 1
          && (current.workSeconds - current.remaining + 1) % voiceInterval === 0
        ) {
          speakSequence()
        }
        return
      }

      if (current.phase === 'work') {
        const completedRounds = current.completedRounds + 1
        playGong(3)
        if (completedRounds >= current.rounds) {
          void finishSnapshot({ ...current, elapsed, completedRounds })
          return
        }

        if (current.restSeconds === 0) {
          playGong(1)
          updateTimer({
            ...current,
            phase: 'work',
            round: current.round + 1,
            remaining: current.workSeconds,
            elapsed,
            completedRounds,
          })
          return
        }

        updateTimer({
          ...current,
          phase: 'rest',
          remaining: current.restSeconds,
          elapsed,
          completedRounds,
        })
        return
      }

      playGong(1)
      updateTimer({
        ...current,
        phase: 'work',
        round: current.round + 1,
        remaining: current.workSeconds,
        elapsed,
      })
    }, 1000)

    return () => window.clearInterval(intervalId)
  }, [finishSnapshot, playGong, speakSequence, timer.status, updateTimer, voiceInterval])

  const start = useCallback(() => {
    const current = timerRef.current
    if (current.status === 'paused') {
      updateTimer({ ...current, status: 'running' })
      return
    }

    finishing.current = false
    setSummary(null)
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
  }, [level, modality, playGong, restSeconds, rounds, updateTimer, workSeconds])

  const pause = useCallback(() => {
    const current = timerRef.current
    if (current.status === 'running') updateTimer({ ...current, status: 'paused' })
  }, [updateTimer])

  const reset = useCallback(() => {
    finishing.current = false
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
    if (current.elapsed < 1) return
    playGong(3)
    void finishSnapshot(current)
  }, [finishSnapshot, playGong])

  const applyPreset = useCallback((preset: 'sparring' | 'bag' | 'amateur') => {
    if (preset === 'sparring') {
      setWorkSeconds(180)
      setRestSeconds(60)
      setRounds(5)
      setLevel('Amador')
    } else if (preset === 'bag') {
      setWorkSeconds(120)
      setRestSeconds(30)
      setRounds(5)
      setLevel('Iniciante')
    } else {
      setWorkSeconds(180)
      setRestSeconds(60)
      setRounds(3)
      setLevel('Amador')
    }
  }, [])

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
    setModality,
    setLevel,
    setSoundMode,
    setSequencesEnabled,
    setVoiceInterval,
    applyPreset,
    start,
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
    start, pause, reset, finish, persistSummary, closeSummary,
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
        </div>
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
