import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import type { UserProfile, UserRole } from '../types/database'

interface SignInResult {
  error: string | null
}

interface AuthContextValue {
  session: Session | null
  profile: UserProfile | null
  loading: boolean
  profileError: string | null
  signIn: (email: string, password: string) => Promise<SignInResult>
  signOut: () => Promise<void>
  retryProfile: () => void
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

function isUserRole(value: unknown): value is UserRole {
  return value === 'admin' || value === 'staff'
}

function translateAuthError(message: string): string {
  const normalized = message.toLowerCase()

  if (normalized.includes('invalid login credentials')) {
    return 'Correo o contraseña incorrectos.'
  }
  if (normalized.includes('email not confirmed')) {
    return 'Tu cuenta aún no ha sido confirmada. Contacta al administrador.'
  }
  if (normalized.includes('too many requests') || normalized.includes('rate limit')) {
    return 'Demasiados intentos. Espera unos minutos e intenta nuevamente.'
  }
  if (normalized.includes('fetch') || normalized.includes('network')) {
    return 'Error de conexión. Verifica tu internet e intenta nuevamente.'
  }

  return 'No se pudo iniciar sesión. Verifica tus datos e intenta nuevamente.'
}

interface ProfileState {
  userId: string
  attempt: number
  profile: UserProfile | null
  error: string | null
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [profileState, setProfileState] = useState<ProfileState | null>(null)
  const [profileAttempt, setProfileAttempt] = useState(0)

  const userId = session?.user?.id ?? null

  useEffect(() => {
    let active = true

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!active) return
        if (error) {
          setSession(null)
        } else {
          setSession(data.session)
        }
      })
      .catch(() => {
        if (!active) return
        setSession(null)
      })
      .finally(() => {
        if (!active) return
        setSessionLoading(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setSessionLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!userId) {
      return
    }

    let active = true

    async function fetchProfile(currentUserId: string, attempt: number) {
      try {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, full_name, role')
          .eq('id', currentUserId)
          .single()

        if (!active) return

        if (error) {
          setProfileState({
            userId: currentUserId,
            attempt,
            profile: null,
            error:
              error.code === 'PGRST116'
                ? 'No se encontró un perfil asignado a esta cuenta. Contacta al administrador.'
                : 'No se pudo cargar tu perfil. Verifica tu conexión e intenta nuevamente.',
          })
          return
        }

        if (
          !data ||
          typeof data.id !== 'string' ||
          typeof data.full_name !== 'string' ||
          !isUserRole(data.role)
        ) {
          setProfileState({
            userId: currentUserId,
            attempt,
            profile: null,
            error:
              'El perfil de esta cuenta tiene datos incompletos o un rol inválido.',
          })
          return
        }

        setProfileState({
          userId: currentUserId,
          attempt,
          profile: {
            id: data.id,
            full_name: data.full_name,
            role: data.role,
          },
          error: null,
        })
      } catch {
        if (!active) return
        setProfileState({
          userId: currentUserId,
          attempt,
          profile: null,
          error:
            'Ocurrió un error de red al consultar tu perfil. Intenta nuevamente.',
        })
      }
    }

    void fetchProfile(userId, profileAttempt)

    return () => {
      active = false
    }
  }, [userId, profileAttempt])

  const signIn = useCallback(
    async (email: string, password: string): Promise<SignInResult> => {
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })

        if (error) {
          return { error: translateAuthError(error.message) }
        }

        return { error: null }
      } catch {
        return {
          error: 'Error de conexión. Verifica tu internet e intenta nuevamente.',
        }
      }
    },
    []
  )

  const signOut = useCallback(async () => {
    try {
      await supabase.auth.signOut()
    } finally {
      setSession(null)
      setProfileState(null)
    }
  }, [])

  const retryProfile = useCallback(() => {
    if (!userId) return
    setProfileAttempt((prev) => prev + 1)
  }, [userId])

  const hasCurrentProfileState =
    userId !== null &&
    profileState !== null &&
    profileState.userId === userId &&
    profileState.attempt === profileAttempt

  const profile = hasCurrentProfileState ? profileState.profile : null
  const profileError = hasCurrentProfileState ? profileState.error : null
  const loading = sessionLoading || (userId !== null && !hasCurrentProfileState)

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      loading,
      profileError,
      signIn,
      signOut,
      retryProfile,
    }),
    [session, profile, loading, profileError, signIn, signOut, retryProfile]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider')
  }
  return context
}
