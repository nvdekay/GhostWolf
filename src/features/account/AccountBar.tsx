import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useFeedback } from '@/app/feedback'
import { useSession } from '@/app/session'
import { Dialog } from '@/components/overlay'
import { loginReturn } from '@/lib/loginReturn'
import { deleteAccount, logout } from '@/services/account'
import { SupportButton } from '@/features/support/SupportSheet'
import { GoogleSheet } from './GoogleSheet'
import './account.css'

export function AccountBar() {
  const fb = useFeedback()
  const { account } = useSession()
  const [login, setLogin] = useState(() => loginReturn.intent === 'home' && !!loginReturn.error)
  const [removing, setRemoving] = useState(false)
  const [busy, setBusy] = useState(false)

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      fb.error(e)
      setRemoving(false)
      setBusy(false)
    }
  }

  return (
    <div className="account">
      {account && <span className="account__email">{account.email}</span>}
      <div className="account__links">
        {account ? (
          <>
            <button className="link-btn" disabled={busy} onClick={() => void run(logout)}>
              Đăng xuất
            </button>
            <button className="link-btn" disabled={busy} onClick={() => setRemoving(true)}>
              Xóa tài khoản
            </button>
          </>
        ) : (
          <button className="link-btn" onClick={() => setLogin(true)}>
            Đăng nhập Google
          </button>
        )}
        <SupportButton />
        <a className="link-btn" href="/privacy.html" target="_blank" rel="noreferrer">
          Quyền riêng tư
        </a>
      </div>
      {login &&
        createPortal(
          <GoogleSheet intent="home" onClose={() => setLogin(false)} />,
          document.getElementById('app-root')!,
        )}
      {removing &&
        createPortal(
          <Dialog
            title="Xóa tài khoản?"
            onClose={() => setRemoving(false)}
            actions={
              <>
                <button className="btn btn-secondary" onClick={() => setRemoving(false)}>
                  Giữ lại
                </button>
                <button
                  className="btn btn-danger"
                  disabled={busy}
                  onClick={() => void run(deleteAccount)}
                >
                  Xóa vĩnh viễn
                </button>
              </>
            }
          >
            <p className="dialog__body">
              Email, vai tùy chỉnh, bộ vai đã lưu và lịch sử phòng bạn tạo sẽ bị xóa, không khôi
              phục được.
            </p>
          </Dialog>,
          document.getElementById('app-root')!,
        )}
    </div>
  )
}
