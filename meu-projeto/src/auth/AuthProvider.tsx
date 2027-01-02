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
import type { Session } from '@supabase/supabase-js'
import { getErrorMessage } from '../lib/errors'
import { supabase } from '../lib/supabase'
import type { Database } from '../lib/database.types'

type Profile = Database['public']['Tables']['perfis']['Row']

type AuthContextValue = {
  session: Session | null
  profile: Profile | null
  loading: boolean
  error: string | null
  refreshProfile: (userId?: string) => Promise<Profile | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const sessionRef = useRef<Session | null>(null)
  const profileRef = useRef<Profile | null>(null)
  const sessionVersion = useRef(0)

  const refreshProfile = useCallback(async (userId?: string) => {
    const id = userId ?? sessionRef.current?.user.id
    if (!id) {
      profileRef.current = null
      setProfile(null)
      return null
    }

    const shouldShowLoading = profileRef.current?.id !== id
    const sessionAtStart = sessionRef.current
    if (shouldShowLoading) setLoading(true)
    setError(null)

    try {
      const { data, error: queryError } = await supabase
        .from('perfis')
        .select('id, ct_id, nome, role, ativo, created_at')
        .eq('id', id)
        .maybeSingle()

      if (queryError) throw queryError
      if (!data) {
        throw new Error(
          'Seu perfil não foi encontrado. Confirme se a migration do banco foi aplicada e se sua conta está vinculada a um CT.',
        )
      }

      if (
        sessionRef.current !== sessionAtStart
        && sessionRef.current?.user.id !== id
      ) return null

      profileRef.current = data
      setProfile(data)
      return data
    } catch (profileError) {
      if (sessionRef.current?.user.id === id) {
        if (profileRef.current?.id !== id) {
          profileRef.current = null
          setProfile(null)
        }
        setError(getErrorMessage(profileError, 'Ocorreu um erro inesperado.'))
      }
      throw profileError
    } finally {
      if (shouldShowLoading && sessionRef.current?.user.id === id) setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true

    const applySession = (nextSession: Session | null) => {
      const currentUserId = sessionRef.current?.user.id
      const version = sessionVersion.current + 1
      sessionVersion.current = version
      sessionRef.current = nextSession
      setSession(nextSession)

      if (!nextSession) {
        profileRef.current = null
        setProfile(null)
        setError(null)
        setLoading(false)
        return
      }

      const sameUser = currentUserId === nextSession.user.id
      const profileAlreadyLoaded = profileRef.current?.id === nextSession.user.id
      if (!sameUser) {
        profileRef.current = null
        setProfile(null)
      }
      if (sameUser && profileAlreadyLoaded) return

      setLoading(true)
      window.setTimeout(() => {
        if (
          active
          && sessionVersion.current === version
          && sessionRef.current?.user.id === nextSession.user.id
        ) {
          void refreshProfile(nextSession.user.id).catch(() => undefined)
        }
      }, 0)
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applySession(nextSession)
    })

    void supabase.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (!active) return
        if (sessionError) {
          setError(getErrorMessage(sessionError, 'Ocorreu um erro inesperado.'))
          setLoading(false)
          return
        }
        applySession(data.session)
      })
      .catch((sessionError: unknown) => {
        if (!active) return
        setError(getErrorMessage(sessionError, 'Ocorreu um erro inesperado.'))
        setLoading(false)
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [refreshProfile])

  const signOut = useCallback(async () => {
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) throw signOutError
  }, [])

  const value = useMemo(
    () => ({ session, profile, loading, error, refreshProfile, signOut }),
    [session, profile, loading, error, refreshProfile, signOut],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth deve ser usado dentro de AuthProvider.')
  return context
}

export function getRoleHome(role: Profile['role']) {
  return role === 'aluno' ? '/aluno' : '/admin/dashboard'
}
