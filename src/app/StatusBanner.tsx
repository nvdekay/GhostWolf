import { useEffect, useState } from 'react'
import { Icon } from '@/components/Icon'
import { appStatus, type AppStatus } from '@/services/status'

const DISMISSED = 'gw.notice'
const REFRESH_MS = 60_000

const stored = () => {
  try {
    return localStorage.getItem(DISMISSED)
  } catch {
    return null
  }
}

/** Hỏi lại mỗi phút khi trang đang mở, và ngay khi người dùng quay lại trang. */
export function StatusBanner() {
  const [status, setStatus] = useState<AppStatus | null>(null)
  const [dismissed, setDismissed] = useState(stored)

  useEffect(() => {
    let alive = true
    const load = () => {
      if (!document.hidden) void appStatus().then((s) => alive && s && setStatus(s))
    }
    load()
    const timer = setInterval(load, REFRESH_MS)
    document.addEventListener('visibilitychange', load)
    return () => {
      alive = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', load)
    }
  }, [])

  const notice = status?.notice && status.notice.id !== dismissed ? status.notice : null
  if (!notice && !status?.maintenance) return null
  return (
    <div className="status-banner" role="status">
      {status?.maintenance && (
        <p>
          <Icon name="alert" size={18} />
          <span>Đang bảo trì, tạm ngừng tạo phòng. Phòng đang mở vẫn chơi bình thường.</span>
        </p>
      )}
      {notice && (
        <p>
          <Icon name="info" size={18} />
          <span>{notice.text}</span>
          <button
            className="status-banner__close"
            aria-label="Ẩn thông báo"
            onClick={() => {
              setDismissed(notice.id)
              try {
                localStorage.setItem(DISMISSED, notice.id)
              } catch {
                // Không nhớ được thì lần mở sau hiện lại.
              }
            }}
          >
            <Icon name="x" size={16} />
          </button>
        </p>
      )}
    </div>
  )
}
