import { useEffect, useState } from 'react'
import { useNav } from '@/app/App'
import { Icon } from '@/components/Icon'
import { Sheet } from '@/components/overlay'
import { saveName, savedName } from '@/lib/playerName'
import { toAppError } from '@/services/errors'
import { startPractice } from '@/services/game'
import './auto.css'

const SIZES = [
  [6, 'Nhanh gọn, 1 Sói'],
  [8, 'Vừa đủ vai, 2 Sói'],
  [10, 'Nhiều vai, có Thợ săn và Cupid'],
] as const

/** Chơi một mình với bot: hai lần chạm từ trang chủ tới thẻ vai. */
export function PracticeSheet({ onClose }: { onClose: () => void }) {
  const nav = useNav()
  const [name, setName] = useState(savedName)
  const [players, setPlayers] = useState<number>(8)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    // Tải sẵn màn chơi trong lúc người dùng đang chọn.
    void import('@/features/join/PlayerRoom')
  }, [])

  const start = async () => {
    if (busy) return
    if (!name.trim()) return setError('Nhập tên của bạn trước đã.')
    setBusy(true)
    setError('')
    try {
      saveName(name)
      const { roomId } = await startPractice(name.trim().slice(0, 40), players)
      nav.go({ name: 'player', roomId })
    } catch (e) {
      setError(toAppError(e).message)
      setBusy(false)
    }
  }

  return (
    <Sheet onClose={onClose} label="Chơi ngay với bot">
      {busy ? (
        <div className="shuffle" role="status">
          <div className="shuffle__cards" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <h2 className="sheet__title">Đang xáo bài…</h2>
          <p className="muted">Bot đang ngồi vào bàn.</p>
        </div>
      ) : (
        <div className="practice">
          <div>
            <div className="eyebrow">Luyện tập</div>
            <h2 className="sheet__title">Chơi ngay với bot</h2>
            <p className="muted">
              Không cần rủ ai, không cần đăng nhập, không giới hạn giờ. Máy điều hành ván, bạn nhận
              một vai bất kỳ.
            </p>
          </div>
          <label className="field">
            <span>Tên của bạn</span>
            <input
              className="input"
              value={name}
              maxLength={40}
              autoComplete="nickname"
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
              onKeyDown={(e) => e.key === 'Enter' && void start()}
            />
          </label>
          <fieldset className="config__mode">
            <legend>Số người trong ván</legend>
            {SIZES.map(([size, sub]) => (
              <label key={size} className="config__mode-option" data-selected={players === size}>
                <input
                  type="radio"
                  name="practice-size"
                  checked={players === size}
                  onChange={() => setPlayers(size)}
                />
                <span>
                  <strong>{size} người</strong>
                  <small>{sub}</small>
                </span>
              </label>
            ))}
          </fieldset>
          {error && (
            <p className="join__err" role="alert">
              <Icon name="alert" size={15} />
              {error}
            </p>
          )}
          <button className="btn btn-ink btn-xl btn-block" onClick={() => void start()}>
            Bắt đầu
            <Icon name="right" />
          </button>
        </div>
      )}
    </Sheet>
  )
}
