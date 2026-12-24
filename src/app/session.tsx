/*
 * Mặc định là phiên ẩn danh Supabase: không đăng ký, danh tính giữ qua refresh. Đăng nhập Google
 * nâng cấp chính phiên đó (giữ nguyên userId); chỉ quản trò cần.
 */
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { googleAccount, type GoogleAccount } from '@/services/account'

interface Session {
  userId: string | null
  /** Tài khoản Google đã liên kết; null là đang ẩn danh. */
  account: GoogleAccount | null
  error: string | null
  retry: () => void
}

const SessionContext = createContext<Session>({
  userId: null,
  account: null,
  error: null,
  retry: () => {},
})

interface SessionResult {
  user: User | null
  error: string | null
}

let sessionInitialization: Promise<SessionResult> | null = null

/** StrictMode mounts effects twice in development; never create two anonymous users concurrently. */
function ensureAnonymousSession() {
  if (sessionInitialization) return sessionInitialization
  sessionInitialization = (async (): Promise<SessionResult> => {
    try {
      const { data } = await supabase.auth.getSession()
      if (data.session?.user) return { user: data.session.user, error: null }
      const result = await supabase.auth.signInAnonymously()
      if (!result.error && result.data.user) return { user: result.data.user, error: null }
    } catch {
      // Normalize network/storage failures to the same retryable user-facing state.
    }
    sessionInitialization = null
    return {
      user: null,
      error: 'Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.',
    }
  })()
  return sessionInitialization
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      setError(null)
      const result = await ensureAnonymousSession()
      if (cancelled) return
      setError(result.error)
      if (result.user) setUser(result.user)
    })()
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      if (s?.user) setUser(s.user)
    })
    return () => {
      cancelled = true
      sub.subscription.unsubscribe()
    }
  }, [attempt])

  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  return (
    <SessionContext.Provider
      value={{ userId: user?.id ?? null, account: googleAccount(user), error, retry }}
    >
      {children}
    </SessionContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSession = () => useContext(SessionContext)
