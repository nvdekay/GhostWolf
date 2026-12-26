/* Các nút mở ván kế tiếp của phòng có quản trò tự động. */
import { useEffect, useState, type ReactNode } from 'react'
import { useNav } from '@/app/App'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { Crescent } from '@/components/ui'
import { refreshRoom } from '@/realtime/roomStore'
import { sendOwnerCommand, startPractice } from '@/services/game'
import type { RoomRow } from '@/services/types'

function useBusy() {
  const fb = useFeedback()
  const [busy, setBusy] = useState(false)
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      fb.error(e)
    } finally {
      setBusy(false)
    }
  }
  return [busy, run] as const
}

export function AutoResultActions({ room, owner }: { room: RoomRow; owner: boolean }) {
  const [busy, run] = useBusy()
  if (!owner) return <p className="muted auto-lobby__hint">Chờ chủ phòng mở ván mới…</p>
  return (
    <button
      className="btn btn-ink btn-lg"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          await sendOwnerCommand(room.id, { type: 'auto.replay' })
          await refreshRoom(room.id)
        })
      }
    >
      <Icon name="reset" />
      {busy ? 'Đang chia vai…' : room.practice ? 'Chơi ván nữa' : 'Chơi lại với nhóm này'}
    </button>
  )
}

/** Bị loại trong ván một mình: xem tiếp, hoặc bỏ qua để chơi ván khác. */
export function NewPractice({ name, players }: { name: string; players: number }) {
  const nav = useNav()
  const [busy, run] = useBusy()
  return (
    <button
      className="btn btn-secondary btn-lg btn-block"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          const { roomId } = await startPractice(name, players)
          nav.go({ name: 'player', roomId })
        })
      }
    >
      <Icon name="reset" />
      {busy ? 'Đang chia vai…' : 'Chơi ván mới'}
    </button>
  )
}

/** Phòng đã chốt mà chưa có vai. Thường chỉ thoáng qua; kẹt thì chủ phòng chia lại được. */
export function DealingScreen({
  room,
  owner,
  header,
}: {
  room: RoomRow
  owner: boolean
  header: ReactNode
}) {
  const [busy, run] = useBusy()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 5_000)
    return () => clearTimeout(timer)
  }, [])
  return (
    <main className="join play">
      {header}
      <div className="join__waiting">
        <div className="moon-ring">
          <Crescent size={60} />
        </div>
        <h1 aria-live="polite">Đang chia vai…</h1>
        {slow && owner && (
          <button
            className="btn btn-ink btn-lg"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await sendOwnerCommand(room.id, { type: 'auto.start' })
                await refreshRoom(room.id)
              })
            }
          >
            Chia vai lại
          </button>
        )}
      </div>
    </main>
  )
}
