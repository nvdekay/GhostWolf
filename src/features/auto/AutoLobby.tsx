import { useRef, useState } from 'react'
import { findRoleDef, MAX_PLAYERS, MIN_PLAYERS, type Counts } from '@engine'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { copyText, inviteUrl } from '@/lib/clipboard'
import { refreshRoom, type RoomSnapshot } from '@/realtime/roomStore'
import { RemoteChat } from '@/features/remote/RemoteChat'
import { sendOwnerCommand } from '@/services/game'
import { sendPlayerCommand } from '@/services/player'
import { fillBots, ownerKick } from '@/services/rooms'
import type { MemberRow, RoomRow } from '@/services/types'
import { DeckSheet } from './DeckSheet'
import { deckFor, startLabel } from './deck'
import '@/features/setup/setup.css'
import './auto.css'

/** Phòng chờ của phòng không có quản trò: ai cũng thấy, chủ phòng có thêm nút điều khiển. */
export function AutoLobby({
  room,
  me,
  snap,
  header,
}: {
  room: RoomRow
  me: MemberRow
  snap: RoomSnapshot
  header: React.ReactNode
}) {
  const fb = useFeedback()
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [starting, setStarting] = useState(false)
  const [custom, setCustom] = useState<Counts | null>(null)
  const [deckOpen, setDeckOpen] = useState(false)
  const [fallback, setFallback] = useState('')
  const members = snap.members.filter((m) => m.status === 'active')
  const n = members.length
  const owner = room.owner_id === me.user_id
  const deck = deckFor(custom, n)
  const [label, canStart] = startLabel(members, deck.problem)
  const target = Math.min(MAX_PLAYERS, n < 6 ? 6 : n < 8 ? 8 : n + 1)

  const guard = async (fn: () => Promise<unknown>) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    try {
      await fn()
      await refreshRoom(room.id)
    } catch (e) {
      fb.error(e)
      await refreshRoom(room.id)
    } finally {
      inFlight.current = false
      setBusy(false)
      setStarting(false)
    }
  }

  const share = async () => {
    const url = inviteUrl(room.code)
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Ghostwolf', text: `Vào phòng “${room.name}”`, url })
        return
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return
      }
    }
    if (await copyText(url)) fb.toast('Đã sao chép link mời')
    else setFallback(url)
  }

  return (
    <main className="join play">
      {header}
      <div className="play__main">
        <section aria-label="Mã phòng" className="framed lobby__code">
          <div className="eyebrow">Mã phòng</div>
          <div
            aria-label={`Mã phòng ${room.code.split('').join(' ')}`}
            role="img"
            className="code-grid"
          >
            {room.code.split('').map((c, i) => (
              <span key={i} aria-hidden="true" className="code-grid__cell">
                {c}
              </span>
            ))}
          </div>
          <button className="btn btn-secondary btn-block" onClick={() => void share()}>
            <Icon name="link" />
            Chia sẻ link mời
          </button>
          {fallback && <p className="lobby__share-text">{fallback}</p>}
        </section>
        <section aria-label="Người trong phòng" className="lobby__people">
          <div className="section-head">
            <h2>Trong phòng</h2>
            <span aria-live="polite" className="gold-text tabular">
              {n} người
            </span>
          </div>
          <ol className="lobby__list">
            {members.map((p) => (
              <li key={p.id} className="card lobby__player">
                <span className="lobby__seat tabular">{p.seat}</span>
                <span className="lobby__who">
                  <span className="lobby__name">
                    {p.name}
                    {p.id === me.id && ' · Bạn'}
                  </span>
                  <span className="lobby__device">
                    {p.bot
                      ? 'Bot · luôn sẵn sàng'
                      : p.user_id === room.owner_id
                        ? 'Chủ phòng'
                        : p.ready
                          ? 'Đã sẵn sàng'
                          : 'Chưa sẵn sàng'}
                  </span>
                </span>
                {owner && p.id !== me.id && (
                  <button
                    className="btn btn-ghost btn-ghost--muted btn-icon"
                    disabled={busy}
                    aria-label={`Mời ${p.name} rời phòng`}
                    onClick={() => void guard(() => ownerKick(p.id))}
                  >
                    <Icon name="x" />
                  </button>
                )}
              </li>
            ))}
          </ol>
          {owner && (
            <div className="auto-lobby__tools">
              <button
                className="btn btn-secondary"
                disabled={busy || n >= MAX_PLAYERS}
                onClick={() => void guard(() => fillBots(room.id, target))}
              >
                <Icon name="plus" />
                Thêm bot cho đủ {target} người
              </button>
              <button
                className="btn btn-secondary"
                disabled={n < MIN_PLAYERS}
                onClick={() => setDeckOpen(true)}
              >
                <Icon name="users" />
                Bộ vai
              </button>
            </div>
          )}
          {owner && n >= MIN_PLAYERS && (
            <p className="lobby__note">
              {deck.problem ??
                Object.entries(deck.counts)
                  .filter(([, count]) => count > 0)
                  .map(([id, count]) => `${count} ${findRoleDef(id)?.name}`)
                  .join(' · ')}
            </p>
          )}
        </section>
        {owner ? (
          <button
            className="btn btn-ink btn-xl btn-block auto-lobby__cta"
            disabled={busy || !canStart}
            onClick={() => {
              setStarting(true)
              void guard(() =>
                sendOwnerCommand(room.id, {
                  type: 'auto.start',
                  ...(custom ? { counts: deck.counts } : {}),
                }),
              )
            }}
          >
            {starting ? 'Đang chia vai…' : label}
          </button>
        ) : (
          <>
            <button
              className="btn btn-ink btn-xl btn-block auto-lobby__cta"
              disabled={busy}
              onClick={() =>
                void guard(() =>
                  sendPlayerCommand(room.id, undefined, { type: 'player.ready', ready: !me.ready }),
                )
              }
            >
              {me.ready ? 'Hủy sẵn sàng' : 'Sẵn sàng'}
            </button>
            {me.ready && (
              <p className="muted auto-lobby__hint" role="status">
                Chờ chủ phòng bắt đầu. Giữ màn hình này mở.
              </p>
            )}
          </>
        )}
      </div>
      <div className="play__side">
        <RemoteChat
          roomId={room.id}
          channel="lobby"
          members={snap.members}
          canSend
          isHost={owner}
        />
      </div>
      {deckOpen && (
        <DeckSheet
          custom={custom}
          players={n}
          onChange={setCustom}
          onClose={() => setDeckOpen(false)}
        />
      )}
    </main>
  )
}
