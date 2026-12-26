/*
 * Đăng nhập Google rời khỏi trang rồi quay lại: nhớ người dùng đang định làm gì, và đọc lỗi Google
 * hoặc Supabase gắn trên URL. Chạy một lần khi tải trang.
 */
export type LoginIntent = 'create' | 'auto' | 'recover' | 'home'

const KEY = 'gw.login'

function read(): { intent: LoginIntent | null; error: string | null } {
  let intent: LoginIntent | null = null
  try {
    intent = sessionStorage.getItem(KEY) as LoginIntent | null
    sessionStorage.removeItem(KEY)
  } catch {
    // Bộ nhớ bị chặn: sau khi đăng nhập chỉ quay về trang chủ.
  }
  if (typeof window === 'undefined') return { intent, error: null }
  const url = new URL(window.location.href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const get = (name: string) => url.searchParams.get(name) ?? hash.get(name)
  const error = get('error_code') ?? get('error')
  if (error) window.history.replaceState(null, '', url.origin + url.pathname)
  // Người dùng bấm Back về trang mà không đăng nhập thì không có `code` lẫn lỗi: coi như chưa làm gì.
  return error || url.searchParams.has('code') ? { intent, error } : { intent: null, error: null }
}

export const loginReturn = read()

export function rememberLoginIntent(intent: LoginIntent) {
  try {
    sessionStorage.setItem(KEY, intent)
  } catch {
    // như trên
  }
}
