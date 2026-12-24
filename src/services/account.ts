/* Đăng nhập Google cho quản trò. Người chơi không cần tài khoản. */
import type { User } from '@supabase/supabase-js'
import { rememberLoginIntent, type LoginIntent } from '@/lib/loginReturn'
import { supabase } from '@/lib/supabase'
import { AppError, fromPostgrest, networkError } from './errors'

const KNOWN = 'gw.google'

/** Máy này từng đăng nhập Google: lần sau vào thẳng tài khoản đó thay vì thử liên kết rồi báo trùng. */
function knownDevice() {
  try {
    return localStorage.getItem(KNOWN) === '1'
  } catch {
    return false
  }
}

export interface GoogleAccount {
  email: string
}

/** Chỉ để hiển thị; quyền thật do `gw_require_host_account` trong database kiểm tra. */
export function googleAccount(user: User | null): GoogleAccount | null {
  const providers = user?.app_metadata.providers as string[] | undefined
  return providers?.includes('google') ? { email: user!.email ?? '' } : null
}

/**
 * Chuyển sang trang Google. `link` gắn Google vào phiên ẩn danh hiện tại (giữ phòng, vai đã lưu);
 * `switch` đăng nhập vào tài khoản đã có, dùng khi Google này đã gắn với phiên khác hoặc máy này
 * từng đăng xuất.
 */
export async function loginWithGoogle(intent: LoginIntent, how: 'link' | 'switch') {
  const request = {
    provider: 'google' as const,
    options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' } },
  }
  rememberLoginIntent(intent)
  const { error } =
    how === 'link' && !knownDevice()
      ? await supabase.auth.linkIdentity(request)
      : await supabase.auth.signInWithOAuth(request)
  if (!error) return
  if (error.name === 'AuthRetryableFetchError') throw networkError()
  throw new AppError('LOGIN_FAILED', 'Chưa mở được đăng nhập Google. Thử lại sau ít phút.')
}

/** Tải lại trang để mở phiên ẩn danh mới và bỏ mọi dữ liệu phòng đang giữ trong bộ nhớ. */
function restart() {
  window.location.replace(window.location.origin)
}

export async function logout() {
  try {
    localStorage.setItem(KNOWN, '1')
  } catch {
    // Không nhớ được thì lần sau hỏi thêm một bước.
  }
  await supabase.auth.signOut({ scope: 'local' })
  restart()
}

export async function deleteAccount() {
  const { error } = await supabase.rpc('delete_my_account')
  if (error) throw fromPostgrest(error)
  await logout()
}

/** Google chặn đăng nhập trong trình duyệt nhúng của các app này. */
export const inAppBrowser = (ua = navigator.userAgent) =>
  /Zalo|FBAN|FBAV|FB_IAB|Messenger|Instagram|TikTok|musical_ly|Line\/|; wv\)/i.test(ua)
