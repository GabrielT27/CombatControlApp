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
import { useAuth } from '../auth/AuthProvider'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import { resolveAnnouncementImage } from '../lib/announcementImage'
import type { Database } from '../lib/database.types'

type AlunoRow = Database['public']['Tables']['alunos']['Row']
type CTrow = Database['public']['Tables']['cts']['Row']
type Presenca = Database['public']['Tables']['presencas']['Row']
type Turma = Database['public']['Tables']['turmas']['Row']
type Comunicado = Database['public']['Tables']['comunicados']['Row']
type Graduacao = Database['public']['Tables']['graduacoes']['Row']
type Mensalidade = Database['public']['Tables']['mensalidades']['Row']
type Treino = Database['public']['Tables']['treinos_cronometro']['Row']

export type StudentRecord = Pick<
  AlunoRow,
  | 'id'
  | 'ct_id'
  | 'user_id'
  | 'nome'
  | 'telefone'
  | 'data_nascimento'
  | 'categoria_idade'
  | 'modalidade'
  | 'graduacao_atual'
  | 'graus_atuais'
  | 'data_ultima_graduacao'
  | 'plano_nome'
  | 'frequencia_semanal_meta'
  | 'status'
  | 'avatar_url'
  | 'consentimento_biometria'
  | 'consentimento_biometria_em'
  | 'consentimento_imagem'
  | 'termo_aptidao_fisica'
  | 'created_at'
>

type StudentDataValue = {
  student: StudentRecord | null
  ct: Pick<
    CTrow,
    | 'id'
    | 'nome'
    | 'razao_social'
    | 'cnpj_cpf'
    | 'email_dpo'
    | 'endereco'
    | 'modalidades_ativas'
    | 'regras_graduacao'
    | 'logo_url'
  > | null
  attendance: Presenca[]
  attendanceCount: number
  classes: Turma[]
  announcements: Comunicado[]
  graduations: Graduacao[]
  fees: Mensalidade[]
  workouts: Treino[]
  warnings: string[]
  loading: boolean
  error: string | null
  reload: () => Promise<void>
  updateStudentAvatar: (avatarUrl: string) => void
}

type StudentDataPayload = Omit<StudentDataValue, 'loading' | 'error' | 'reload' | 'updateStudentAvatar'>

const emptyData: StudentDataPayload = {
  student: null,
  ct: null,
  attendance: [],
  attendanceCount: 0,
  classes: [],
  announcements: [],
  graduations: [],
  fees: [],
  workouts: [],
  warnings: [],
}

const StudentDataContext = createContext<StudentDataValue | null>(null)

export function StudentDataProvider({ children }: { children: ReactNode }) {
  const { session, profile } = useAuth()
  const [data, setData] = useState<StudentDataPayload>(emptyData)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const reload = useCallback(async () => {
    const userId = session?.user.id
    const ctId = profile?.ct_id
    if (!userId || !ctId) {
      if (mounted.current) setLoading(false)
      return
    }

    setLoading(true)
    setError(null)

    try {
      const { data: student, error: studentError } = await supabase
        .from('alunos')
        .select(
          'id, ct_id, user_id, nome, telefone, data_nascimento, categoria_idade, modalidade, graduacao_atual, graus_atuais, data_ultima_graduacao, plano_nome, frequencia_semanal_meta, status, avatar_url, consentimento_biometria, consentimento_biometria_em, consentimento_imagem, termo_aptidao_fisica, created_at',
        )
        .eq('ct_id', ctId)
        .eq('user_id', userId)
        .maybeSingle()

      if (studentError) throw studentError
      if (!student) {
        throw new Error(
          'Seu usuário ainda não está vinculado a um cadastro de aluno neste CT.',
        )
      }

      const { data: ct, error: ctError } = await supabase
        .from('cts')
        .select('id, nome, razao_social, cnpj_cpf, email_dpo, endereco, modalidades_ativas, regras_graduacao, logo_url')
        .eq('id', ctId)
        .maybeSingle()

      if (ctError) throw ctError
      if (!ct) throw new Error('O CT associado ao seu perfil não foi encontrado.')

      const [
        attendanceResult,
        attendanceCountResult,
        classesResult,
        announcementsResult,
        graduationsResult,
        feesResult,
        workoutsResult,
      ] = await Promise.all([
        fetchAllPages((from, to) => supabase
          .from('presencas')
          .select('*')
          .eq('ct_id', ctId)
          .eq('aluno_id', student.id)
          .order('data', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)),
        supabase.from('presencas').select('id', { count: 'exact', head: true })
          .eq('ct_id', ctId).eq('aluno_id', student.id),
        fetchAllPages((from, to) => supabase
          .from('turmas')
          .select('*')
          .eq('ct_id', ctId)
          .eq('ativa', true)
          .order('horario_inicio')
          .order('id', { ascending: true })
          .range(from, to)),
        fetchAllPages((from, to) => supabase
          .from('comunicados')
          .select('*')
          .eq('ct_id', ctId)
          .order('fixado', { ascending: false })
          .order('created_at', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)),
        fetchAllPages((from, to) => supabase
          .from('graduacoes')
          .select('*')
          .eq('ct_id', ctId)
          .eq('aluno_id', student.id)
          .order('data_conquista', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)),
        fetchAllPages((from, to) => supabase
          .from('mensalidades')
          .select('*')
          .eq('ct_id', ctId)
          .eq('aluno_id', student.id)
          .order('data_vencimento', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)),
        fetchAllPages((from, to) => supabase
          .from('treinos_cronometro')
          .select('*')
          .eq('ct_id', ctId)
          .eq('aluno_id', student.id)
          .order('data_treino', { ascending: false })
          .order('id', { ascending: true })
          .range(from, to)),
      ])

      const warnings: string[] = []
      if (attendanceResult.error) warnings.push(`Presenças: ${getErrorMessage(attendanceResult.error, 'Não foi possível carregar as presenças.')}`)
      if (attendanceCountResult.error) warnings.push(`Total de presenças: ${getErrorMessage(attendanceCountResult.error, 'Não foi possível contar as presenças.')}`)
      if (classesResult.error) warnings.push(`Turmas: ${getErrorMessage(classesResult.error, 'Não foi possível carregar as turmas.')}`)
      if (announcementsResult.error) warnings.push(`Comunicados: ${getErrorMessage(announcementsResult.error, 'Não foi possível carregar os comunicados.')}`)
      if (graduationsResult.error) warnings.push(`Graduações: ${getErrorMessage(graduationsResult.error, 'Não foi possível carregar as graduações.')}`)
      if (feesResult.error) warnings.push(`Mensalidades: ${getErrorMessage(feesResult.error, 'Não foi possível carregar as mensalidades.')}`)
      if (workoutsResult.error) warnings.push(`Treinos: ${getErrorMessage(workoutsResult.error, 'Não foi possível carregar os treinos.')}`)

      const announcements = await Promise.all((announcementsResult.data ?? []).map(async (announcement) => {
        try {
          return {
            ...announcement,
            imagem_url: await resolveAnnouncementImage(announcement.imagem_url),
          }
        } catch (imageError) {
          warnings.push(`Imagem do comunicado "${announcement.titulo}": ${getErrorMessage(imageError, 'Não foi possível carregar a imagem.')}`)
          return { ...announcement, imagem_url: null }
        }
      }))

      if (mounted.current) {
        setData({
          student,
          ct,
          attendance: attendanceResult.data ?? [],
          attendanceCount: attendanceCountResult.count ?? attendanceResult.data.length,
          classes: classesResult.data ?? [],
          announcements,
          graduations: graduationsResult.data ?? [],
          fees: feesResult.data ?? [],
          workouts: workoutsResult.data ?? [],
          warnings,
        })
      }
    } catch (loadError) {
      if (mounted.current) {
        setError(getErrorMessage(loadError, 'Não foi possível carregar os dados do aluno.'))
        setData(emptyData)
      }
    } finally {
      if (mounted.current) setLoading(false)
    }
  }, [session?.user.id, profile?.ct_id])

  const updateStudentAvatar = useCallback((avatarUrl: string) => {
    setData((current) => current.student
      ? { ...current, student: { ...current.student, avatar_url: avatarUrl } }
      : current)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const value = useMemo(
    () => ({ ...data, loading, error, reload, updateStudentAvatar }),
    [data, loading, error, reload, updateStudentAvatar],
  )

  return (
    <StudentDataContext.Provider value={value}>
      {children}
    </StudentDataContext.Provider>
  )
}

export function useStudentData() {
  const context = useContext(StudentDataContext)
  if (!context) {
    throw new Error('useStudentData deve ser usado dentro de StudentDataProvider.')
  }
  return context
}

export function parseDateOnly(value: string) {
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return new Date(year, month - 1, day)
}

export function getMonday(date: Date) {
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate())
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  monday.setHours(0, 0, 0, 0)
  return monday
}

export function dateKey(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getWeeklyStreak(attendance: Presenca[], weeklyGoal: number, now = new Date()) {
  if (weeklyGoal < 1) return 0

  const counts = new Map<string, number>()
  for (const record of attendance) {
    const week = dateKey(getMonday(parseDateOnly(record.data)))
    counts.set(week, (counts.get(week) ?? 0) + 1)
  }

  let week = getMonday(now)
  if ((counts.get(dateKey(week)) ?? 0) < weeklyGoal) {
    week.setDate(week.getDate() - 7)
  }

  let streak = 0
  for (let index = 0; index < 260; index += 1) {
    if ((counts.get(dateKey(week)) ?? 0) < weeklyGoal) break
    streak += 1
    week.setDate(week.getDate() - 7)
  }
  return streak
}

export function formatDate(value: string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('pt-BR', options).format(
    value.length === 10 ? parseDateOnly(value) : new Date(value),
  )
}

export function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value)
}
