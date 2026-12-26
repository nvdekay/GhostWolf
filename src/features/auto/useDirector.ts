/*
 * Thay người quản trò bấm chuyển bước: hỏi server "tới lúc chưa" (docs/bot-host.md mục 4.2).
 * Server quyết định mọi thứ; hook này chỉ lo hỏi đúng lúc và tự tải lại khi máy đang giữ dữ liệu cũ.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { noteServerTime } from '@/lib/serverClock'
import { refreshRoom, type RoomSnapshot } from '@/realtime/roomStore'
import { AppError } from '@/services/errors'
import { advanceGame } from '@/services/game'

/** Lỗi liên tục quá lâu mới báo: mất mạng thoáng qua thì người chơi không cần biết. */
const STALL_MS = 8_000

/**
 * Thứ hạng của máy này trong những máy đang online. Hạng 0 gọi chính; các máy sau chỉ gọi khi lượt
 * đứng yên lâu hơn, để thế chỗ máy chính bị trình duyệt cho ngủ.
 */
export function callerRank(
  members: { id: string; seat: number; bot: boolean; status: string }[],
  online: ReadonlySet<string>,
  me: string,
): number {
  return members
    .filter((m) => m.status === 'active' && !m.bot && (m.id === me || online.has(m.id)))
    .sort((a, b) => a.seat - b.seat)
    .findIndex((m) => m.id === me)
}

export function useDirector(snap: RoomSnapshot): { stalled: boolean; nudge: () => void } {
  const { room, game, me } = snap
  const running = !!room?.owner_id && !!game && ['sent', 'playing'].includes(game.status)
  const active = running && me?.status === 'active' && snap.remotePhase?.game_id === game?.id
  const roomId = room?.id
  const gameId = game?.id
  const sequence = snap.remotePhase?.sequence
  const rank = me ? Math.max(0, callerRank(snap.members, snap.online, me.id)) : 0
  const rankRef = useRef(rank)
  const kick = useRef<() => void>(() => {})
  const [stalled, setStalled] = useState(false)

  useEffect(() => {
    rankRef.current = rank
  }, [rank])

  useEffect(() => {
    if (!active || !roomId || !gameId || sequence === undefined) return
    let stopped = false
    let busy = false
    let again = false
    let failures = 0
    let failingSince = 0
    let timer: ReturnType<typeof setTimeout>
    const backup = () => (rankRef.current ? 1_000 + rankRef.current * 1_000 : 0)
    const later = (ms: number) => {
      clearTimeout(timer)
      if (!stopped) timer = setTimeout(() => void ask(), ms)
    }
    const ask = async () => {
      if (stopped) return
      if (busy) {
        again = true
        return
      }
      busy = true
      clearTimeout(timer)
      let wait = 1_000
      try {
        const res = await advanceGame(gameId, sequence)
        noteServerTime(res.now)
        failures = 0
        if (!stopped) setStalled(false)
        if (res.result === 'wait') wait = res.retryMs + backup()
        else await refreshRoom(roomId)
      } catch (error) {
        const code = error instanceof AppError ? error.code : ''
        if (code === 'ROOM_CLOSED' || code === 'NOT_MEMBER') {
          await refreshRoom(roomId)
          wait = 15_000
        } else {
          if (!failures++) failingSince = Date.now()
          if (!stopped && Date.now() - failingSince > STALL_MS) setStalled(true)
          wait = Math.min(8_000, 1_000 * 2 ** (failures - 1))
        }
      } finally {
        busy = false
      }
      later(again ? 0 : wait)
      again = false
    }
    kick.current = () => void ask()
    const visible = () => !document.hidden && void ask()
    document.addEventListener('visibilitychange', visible)
    later(100 + backup())
    return () => {
      stopped = true
      clearTimeout(timer)
      kick.current = () => {}
      document.removeEventListener('visibilitychange', visible)
    }
  }, [active, roomId, gameId, sequence])

  return { stalled: active && stalled, nudge: useCallback(() => kick.current(), []) }
}
