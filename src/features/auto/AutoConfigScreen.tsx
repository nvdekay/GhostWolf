import { useState } from 'react'
import { DEFAULT_REMOTE_SETTINGS } from '@shared/remote.ts'
import { useNav } from '@/app/App'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { BottomBar, Ornament, Paper, SwitchRow, TopBar } from '@/components/ui'
import { saveName, savedName } from '@/lib/playerName'
import { createAutoRoom } from '@/services/rooms'
import '@/features/setup/setup.css'

const PACES = [
  ['fast', 'Nhanh', 'Bàn 90 giây, chọn 30 giây', 90, 30, 30],
  ['normal', 'Vừa', 'Bàn 3 phút, chọn 45 giây', 180, 45, 45],
  ['slow', 'Thong thả', 'Bàn 5 phút, chọn 1 phút', 300, 60, 60],
] as const

/** Phòng nhóm không cần quản trò. */
export function AutoConfigScreen() {
  const nav = useNav()
  const fb = useFeedback()
  const [name, setName] = useState('Ván tối thứ Sáu')
  const [player, setPlayer] = useState(savedName)
  const [pace, setPace] = useState<(typeof PACES)[number][0]>('normal')
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const create = async () => {
    if (!player.trim()) return setError('Nhập tên của bạn trước đã.')
    setBusy(true)
    try {
      saveName(player)
      const [, , , discussionSeconds, nightActionSeconds, voteSeconds] = PACES.find(
        ([id]) => id === pace,
      )!
      const room = await createAutoRoom(name.trim() || 'Ván mới', player.trim(), {
        ...DEFAULT_REMOTE_SETTINGS,
        mode: 'remote',
        revealOnDeath: reveal,
        discussionSeconds,
        nightActionSeconds,
        voteSeconds,
      })
      nav.go({ name: 'player', roomId: room.id })
    } catch (e) {
      fb.error(e)
      setBusy(false)
    }
  }

  return (
    <Paper label="Tạo phòng không cần quản trò">
      <TopBar onBack={() => nav.go({ name: 'choose' })} backLabel="Quay lại" title="Tạo phòng" />
      <main className="config">
        <div className="hero">
          <div className="eyebrow">Chơi từ xa</div>
          <h1>Không cần quản trò</h1>
          <Ornament />
          <p>
            Máy điều hành ván, ai cũng có vai, kể cả bạn. Mỗi người dùng một thiết bị; thiếu người
            thì thêm bot.
          </p>
        </div>
        <div className="config__form">
          <div className="field">
            <label htmlFor="aplayer">Tên của bạn</label>
            <input
              id="aplayer"
              className="input"
              value={player}
              maxLength={40}
              autoComplete="nickname"
              aria-invalid={!!error}
              onChange={(e) => {
                setPlayer(e.target.value)
                setError('')
              }}
            />
            {error && (
              <p className="join__err" role="alert">
                <Icon name="alert" size={15} />
                {error}
              </p>
            )}
          </div>
          <div className="field">
            <label htmlFor="aname">Tên ván</label>
            <input
              id="aname"
              className="input"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <fieldset className="config__mode">
            <legend>Nhịp chơi</legend>
            {PACES.map(([id, title, sub]) => (
              <label key={id} className="config__mode-option" data-selected={pace === id}>
                <input
                  type="radio"
                  name="pace"
                  checked={pace === id}
                  onChange={() => setPace(id)}
                />
                <span>
                  <strong>{title}</strong>
                  <small>{sub}. Mọi người xong sớm thì đi tiếp luôn.</small>
                </span>
              </label>
            ))}
          </fieldset>
          <section className="config__switches">
            <SwitchRow
              title="Công bố vai khi bị loại"
              sub="Hiện vai người bị loại trên máy mọi người"
              checked={reveal}
              onToggle={() => setReveal(!reveal)}
              label="Công bố vai khi bị loại"
            />
          </section>
        </div>
      </main>
      <BottomBar>
        <button
          className="btn btn-ink btn-lg bar-main"
          onClick={() => void create()}
          disabled={busy}
        >
          {busy ? 'Đang tạo phòng…' : 'Tạo phòng và mời bạn'}
          <Icon name="right" />
        </button>
      </BottomBar>
    </Paper>
  )
}
