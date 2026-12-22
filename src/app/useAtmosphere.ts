import { useEffect, useRef } from 'react'
import type { PublicState } from '@engine'
import { play, setNightAmbience } from '@/lib/sound'
import { useFeedback } from './feedback'
import { momentOf } from './moments'

/**
 * Không khí của ván: chuyển cảnh, âm thanh và nền ngày/đêm theo dữ liệu công khai.
 * `sound` tắt ở máy người chơi cùng phòng: chỉ máy quản trò phát, tránh cả bàn kêu lệch nhau.
 */
export function useAtmosphere(
  game: { id: string; public_state: PublicState } | null | undefined,
  { sound, me }: { sound: boolean; me?: string },
) {
  const fb = useFeedback()
  const last = useRef<{ id: string; pub: PublicState } | null>(null)
  const pub = game?.public_state
  const gameId = game?.id
  const night = pub?.status === 'playing' && pub.phase === 'night'

  useEffect(() => {
    if (!pub || !gameId) return
    const prev = last.current
    last.current = { id: gameId, pub }
    // Lần đầu mở màn hình (kể cả tải lại trang) không diễn lại cảnh cũ.
    if (!prev || prev.id !== gameId) return
    const moment = momentOf(prev.pub, pub)
    if (!moment) return
    const names = (ids: string[]) =>
      ids.map((id) => pub.players.find((p) => p.id === id)?.name).join(', ')
    const cue = (name: Parameters<typeof play>[0]) => sound && play(name)
    switch (moment.kind) {
      case 'night':
        fb.curtain('Màn đêm buông xuống', `Đêm ${moment.day}`, 'moon')
        cue('howl')
        break
      case 'dawn':
        fb.curtain(
          moment.deaths.length ? `${names(moment.deaths)} không qua khỏi` : 'Đêm qua bình yên',
          `Ngày ${moment.day}`,
          'sun',
        )
        cue(moment.deaths.length ? 'death' : 'dawn')
        break
      case 'death':
        fb.curtain('Đã bị loại', names(moment.deaths), 'skull')
        cue('death')
        break
      case 'votes':
        cue('drum')
        break
      case 'result':
        cue(!me || moment.winners.includes(me) ? 'victory' : 'defeat')
        break
    }
  }, [pub, gameId, sound, me, fb])

  useEffect(() => {
    const el = document.getElementById('app-root')
    if (el) el.dataset.night = String(night)
    setNightAmbience(night && sound)
    return () => {
      if (el) el.dataset.night = 'false'
      setNightAmbience(false)
    }
  }, [night, sound])
}
