import type { Session, User } from '@supabase/supabase-js'
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { env } from './env'
import { supabase } from './supabase'
import type { UserProfile } from './types'

interface AuthContextValue {
  isConfigured: boolean
  loading: boolean
  session: Session | null
  user: User | null
  profile: UserProfile | null
  isOwner: boolean
  authError: string | null
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState<boolean>(env.isSupabaseConfigured)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [authError, setAuthError] = useState<string | null>(null)

  const loadProfile = async (userId: string) => {
    if (!supabase) return
    const { data, error } = await supabase
      .from('user_profiles')
      .select('id, email, full_name, phone, role, is_active, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle()

    if (error) {
      setAuthError(`Could not load your profile: ${error.message}`)
      setProfile(null)
      return
    }
    if (!data) {
      setAuthError('Your account does not have a user profile yet. Ask the owner to finish setup.')
      setProfile(null)
      return
    }
    if (!data.is_active) {
      await supabase.auth.signOut()
      setAuthError('Your account has been disabled by the owner.')
      setProfile(null)
      setSession(null)
      return
    }
    setAuthError(null)
    setProfile(data as UserProfile)
  }

  useEffect(() => {
    if (!supabase) {
      return
    }
    let active = true
    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return
      if (error) {
        setAuthError(error.message)
      }
      setSession(data.session)
      if (data.session?.user) {
        await loadProfile(data.session.user.id)
      }
      if (active) setLoading(false)
    })

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      if (nextSession?.user) {
        void loadProfile(nextSession.user.id)
      } else {
        setProfile(null)
      }
    })

    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [])

  const signIn = async (email: string, password: string): Promise<{ error: string | null }> => {
    if (!supabase) {
      return { error: 'Supabase is not configured yet.' }
    }
    setAuthError(null)
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim().toLowerCase(),
      password,
    })
    if (error) {
      return { error: error.message }
    }
    if (data.user) {
      await loadProfile(data.user.id)
    }
    return { error: null }
  }

  const signOut = async () => {
    if (supabase) {
      await supabase.auth.signOut()
    }
    setSession(null)
    setProfile(null)
    setAuthError(null)
  }

  const refreshProfile = async () => {
    if (session?.user) {
      await loadProfile(session.user.id)
    }
  }

  return (
    <AuthContext.Provider
      value={{
        isConfigured: env.isSupabaseConfigured,
        loading,
        session,
        user: session?.user ?? null,
        profile,
        isOwner: Boolean(profile?.is_active && profile.role === 'owner'),
        authError,
        signIn,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
