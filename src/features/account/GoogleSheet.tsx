import { useEffect, useState } from 'react'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { Sheet } from '@/components/overlay'
import { copyText } from '@/lib/clipboard'
import { loginReturn, type LoginIntent } from '@/lib/loginReturn'
import { inAppBrowser, loginWithGoogle } from '@/services/account'
import { toAppError } from '@/services/errors'
import './account.css'

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  )
}

const message = (code: string | null) =>
  !code || code === 'identity_already_exists'
    ? ''
    : code === 'access_denied'
      ? 'Bạn chưa hoàn tất đăng nhập Google. Bấm nút bên dưới để thử lại.'
      : 'Đăng nhập Google không thành công. Thử lại.'

export function GoogleSheet({ intent, onClose }: { intent: LoginIntent; onClose: () => void }) {
  const fb = useFeedback()
  const [busy, setBusy] = useState(false)
  const [exists] = useState(() => loginReturn.error === 'identity_already_exists')
  const [error, setError] = useState(() => message(loginReturn.error))

  useEffect(() => {
    // Lỗi của lần đăng nhập vừa rồi chỉ hiện một lần.
    loginReturn.error = null
    // Bấm Back từ trang Google: trình duyệt khôi phục trang cũ với nút còn đang "bận".
    const restored = () => setBusy(false)
    window.addEventListener('pageshow', restored)
    return () => window.removeEventListener('pageshow', restored)
  }, [])

  const login = async () => {
    setBusy(true)
    setError('')
    try {
      await loginWithGoogle(intent, exists ? 'switch' : 'link')
    } catch (e) {
      setError(toAppError(e).message)
      setBusy(false)
    }
  }

  const title = exists ? 'Tài khoản này đã dùng Ghostwolf' : 'Đăng nhập để làm quản trò'
  return (
    <Sheet onClose={onClose} label={title}>
      <div className="google-login">
        <div>
          <div className="eyebrow">Quản trò</div>
          <h2 className="sheet__title">{title}</h2>
          <p className="muted">
            {exists
              ? 'Tiếp tục để mở tài khoản đó trên máy này. Phòng và vai bạn tạo khi chưa đăng nhập trên máy này sẽ không chuyển sang.'
              : 'Phòng và bộ vai của bạn được giữ theo tài khoản, mở lại được trên máy khác. Người chơi không cần đăng nhập.'}
          </p>
        </div>
        {inAppBrowser() ? (
          <>
            <p className="google-login__err" role="alert">
              <Icon name="alert" size={15} />
              Google không cho đăng nhập trong ứng dụng này. Mở trang bằng Chrome hoặc Safari.
            </p>
            <button
              className="btn btn-ink btn-lg btn-block"
              onClick={async () => {
                const copied = await copyText(window.location.origin)
                fb.toast(copied ? 'Đã sao chép địa chỉ trang' : window.location.origin)
              }}
            >
              Sao chép địa chỉ trang
            </button>
          </>
        ) : (
          <button className="google-btn" disabled={busy} onClick={() => void login()}>
            <GoogleMark />
            {busy ? 'Đang mở Google…' : 'Tiếp tục với Google'}
          </button>
        )}
        {error && (
          <p className="google-login__err" role="alert">
            <Icon name="alert" size={15} />
            {error}
          </p>
        )}
        <p className="muted google-login__legal">
          Khi tiếp tục, bạn đồng ý với{' '}
          <a href="/privacy.html" target="_blank" rel="noreferrer">
            chính sách quyền riêng tư
          </a>
          .
        </p>
      </div>
    </Sheet>
  )
}
