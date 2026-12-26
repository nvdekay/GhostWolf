import { useEffect, useRef, useState } from 'react'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { SoundToggle } from '@/components/SoundToggle'
import { narrate } from '@/features/auto/narration'
import { NewPractice } from '@/features/auto/AutoResultActions'
import { HoldToReveal } from '@/features/join/HoldToReveal'
import type { RoleView } from '@/features/roles/roles'
import { cssVars } from '@/lib/css'
import { serverNow } from '@/lib/serverClock'
import { play } from '@/lib/sound'
import type { RoomSnapshot } from '@/realtime/roomStore'
import { sendPlayerCommand } from '@/services/player'
import type { GamePromptRow, GameRow, MemberRow, RoomRow } from '@/services/types'
import { RemoteChat } from './RemoteChat'
import '@/features/auto/auto.css'
import './remote.css'

const PHASE_LABEL: Record<string, string> = {
  role_confirmation: 'Chờ mọi người xác nhận vai',
  night_action: 'Ngôi làng đang ngủ',
  night_review: 'Quản trò đang xem lại kết quả đêm',
  day_announcement: 'Trời sáng',
  effect_resolution: 'Đang xử lý hiệu ứng',
  day_discussion: 'Thảo luận ban ngày',
  day_voting: 'Bỏ phiếu',
  vote_result: 'Đang chờ công bố kết quả',
  game_result: 'Kết quả ván',
}

/** `tick`: kêu 10 giây cuối — chỉ cho đồng hồ công khai, không cho lượt bí mật. */
function Deadline({ value, tick = false }: { value: string | null; tick?: boolean }) {
  const [now, setNow] = useState(serverNow)
  useEffect(() => {
    if (!value) return
    const id = setInterval(() => setNow(serverNow()), 1000)
    return () => clearInterval(id)
  }, [value])
  const left = value ? Math.max(0, Math.ceil((new Date(value).getTime() - now) / 1000)) : 0
  useEffect(() => {
    if (tick && left > 0 && left <= 10) play('tick')
  }, [tick, left])
  if (!value) return null
  return (
    <span className="remote-game__deadline tabular" aria-label={`${left} giây còn lại`}>
      {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
    </span>
  )
}

function PromptCard({
  room,
  game,
  prompt,
  snap,
  nudge,
}: {
  room: RoomRow
  game: GameRow
  prompt: GamePromptRow
  snap: RoomSnapshot & { refresh: () => Promise<void> }
  nudge: () => void
}) {
  const fb = useFeedback()
  const submitted = snap.submissions.find((row) => row.prompt_id === prompt.id)
  // Phù thủy gửi `targets: []` kèm `poison`: phải đọc `poison`, nếu không tải lại trang là mất.
  const submittedTargets = submitted?.payload.poison
    ? [submitted.payload.poison]
    : (submitted?.payload.targets ?? [])
  const [key, setKey] = useState(prompt.id)
  const [targets, setTargets] = useState<string[]>(submittedTargets)
  const [heal, setHeal] = useState(!!submitted?.payload.heal)
  const [busy, setBusy] = useState(false)
  if (key !== prompt.id) {
    setKey(prompt.id)
    setTargets(submittedTargets)
    setHeal(!!submitted?.payload.heal)
  }

  const toggle = (id: string) =>
    setTargets((current) => {
      if (current.includes(id)) return current.filter((target) => target !== id)
      if (prompt.payload.max === 1) return [id]
      return [...current, id].slice(-prompt.payload.max)
    })
  const valid =
    prompt.kind === 'witch' ||
    (targets.length >= prompt.payload.min && targets.length <= prompt.payload.max)

  const submit = async () => {
    setBusy(true)
    try {
      await sendPlayerCommand(
        room.id,
        game.id,
        prompt.kind === 'vote'
          ? {
              type: 'vote.submit',
              phaseSequence: prompt.phase_sequence,
              candidateId: targets[0] ?? null,
            }
          : {
              type: 'action.submit',
              promptId: prompt.id,
              phaseSequence: prompt.phase_sequence,
              payload:
                prompt.kind === 'witch'
                  ? { targets: [], heal, poison: targets[0] ?? null }
                  : { targets },
            },
      )
      nudge()
      await snap.refresh()
      if (!room.owner_id) fb.toast(submitted ? 'Đã cập nhật lựa chọn' : 'Server đã nhận hành động')
    } catch (error) {
      fb.error(error)
    } finally {
      setBusy(false)
    }
  }

  // Quản trò tự động không chờ ai: gần hết giờ mà đã chọn nhưng quên bấm gửi thì gửi giúp.
  const autoSubmit = useRef(() => {})
  useEffect(() => {
    autoSubmit.current = () => {
      const chosen = targets.length > 0 || heal
      if (room.owner_id && chosen && valid && !submitted && !busy) void submit()
    }
  })
  useEffect(() => {
    if (!prompt.deadline) return
    const left = new Date(prompt.deadline).getTime() - serverNow() - 2_000
    const timer = setTimeout(() => autoSubmit.current(), Math.max(0, left))
    return () => clearTimeout(timer)
  }, [prompt.id, prompt.deadline])

  return (
    <section className="remote-prompt" aria-label="Hành động bí mật">
      <div className="remote-prompt__head">
        <div>
          <span className="eyebrow">Chỉ bạn nhìn thấy</span>
          <h2>{prompt.payload.title}</h2>
        </div>
        <Deadline value={prompt.deadline} />
      </div>
      <p className="muted">{prompt.payload.instructions}</p>
      {prompt.kind === 'witch' && prompt.payload.wolfVictim && (
        <div className="note-box">Bầy Sói đang nhắm tới {prompt.payload.wolfVictim.name}.</div>
      )}
      {prompt.kind === 'witch' && prompt.payload.healAvailable && (
        <label className="remote-prompt__heal">
          <input
            type="checkbox"
            checked={heal}
            onChange={(event) => setHeal(event.target.checked)}
          />
          Dùng bình cứu
        </label>
      )}
      {prompt.payload.targets.length > 0 && (
        <div className="remote-prompt__targets">
          {prompt.payload.targets.map((target) => (
            <button
              key={target.id}
              className="btn btn-secondary"
              aria-pressed={targets.includes(target.id)}
              onClick={() => toggle(target.id)}
            >
              {target.name}
            </button>
          ))}
        </div>
      )}
      <button className="btn btn-ink btn-lg btn-block" disabled={!valid || busy} onClick={submit}>
        {busy
          ? 'Đang gửi…'
          : submitted
            ? prompt.kind === 'vote'
              ? 'Đổi phiếu'
              : 'Cập nhật lựa chọn'
            : prompt.kind === 'vote'
              ? 'Gửi phiếu'
              : prompt.kind === 'seer_result'
                ? 'Đã xem, đi ngủ'
                : 'Xác nhận hành động'}
      </button>
      <p className="remote-prompt__status" role="status">
        {busy
          ? 'Đang gửi tới server'
          : submitted
            ? `Đã ghi nhận · lần ${submitted.revision}`
            : room.owner_id && prompt.deadline && targets.length > 0
              ? 'Hết giờ sẽ tự gửi lựa chọn này'
              : 'Chưa gửi'}
      </p>
    </section>
  )
}

/** Bước không cần chọn gì: bấm khi đã đọc xong hoặc bàn xong. */
function ContinueCard({
  room,
  game,
  prompt,
  snap,
  nudge,
}: {
  room: RoomRow
  game: GameRow
  prompt: GamePromptRow
  snap: RoomSnapshot & { refresh: () => Promise<void> }
  nudge: () => void
}) {
  const fb = useFeedback()
  const [busy, setBusy] = useState(false)
  const done = snap.submissions.some((row) => row.prompt_id === prompt.id)
  const phase = snap.remotePhase
  const go = async () => {
    setBusy(true)
    try {
      await sendPlayerCommand(room.id, game.id, {
        type: 'action.submit',
        promptId: prompt.id,
        phaseSequence: prompt.phase_sequence,
        payload: { targets: [] },
      })
      nudge()
      await snap.refresh()
    } catch (error) {
      fb.error(error)
    } finally {
      setBusy(false)
    }
  }
  const count = phase && phase.required_count > 1
  const label =
    phase?.kind !== 'day_discussion'
      ? 'Tiếp tục'
      : count
        ? `Sẵn sàng bỏ phiếu (${phase.submitted_count}/${phase.required_count})`
        : 'Vào bỏ phiếu'
  return (
    <button
      className="btn btn-ink btn-xl btn-block"
      disabled={busy || done}
      onClick={() => void go()}
    >
      {done && count ? `Chờ người khác (${phase.submitted_count}/${phase.required_count})` : label}
      {!done && <Icon name="right" />}
    </button>
  )
}

export function RemotePlayerGame({
  room,
  game,
  me,
  role,
  snap,
  nudge,
  onLeave,
}: {
  room: RoomRow
  game: GameRow
  me: MemberRow
  role: RoleView
  snap: RoomSnapshot & { refresh: () => Promise<void> }
  nudge: () => void
  onLeave: () => void
}) {
  const phase = snap.remotePhase
  const prompt = snap.prompts.find(
    (row) => row.member_id === me.id && row.phase_sequence === phase?.sequence,
  )
  const pub = game.public_state
  const night = pub.phase === 'night'
  const news = pub.log.slice(-5).reverse()
  const myPublic = game.public_state.players.find((player) => player.id === me.id)
  const canPublicChat =
    game.status === 'ended' || (phase?.kind === 'day_discussion' && (myPublic?.alive ?? false))
  const narration =
    room.owner_id && phase
      ? narrate({
          pub,
          phase: phase.kind,
          prompt: prompt
            ? { kind: prompt.kind, min: prompt.payload.min, max: prompt.payload.max }
            : null,
          submitted: !!prompt && snap.submissions.some((row) => row.prompt_id === prompt.id),
          alive: myPublic?.alive ?? true,
          solo: room.practice,
        })
      : ''

  return (
    <main className="join play remote-game">
      <div className="join__bar join__bar--split">
        <span className="muted join__meta">
          {room.name} · {me.name}
        </span>
        <div className="join__tools">
          <SoundToggle />
          <button className="btn btn-ghost btn-ghost--muted" onClick={onLeave}>
            Rời phòng
          </button>
        </div>
      </div>
      <div className="play__main">
        <div className="join__phase" data-night={night}>
          <span className="gold-text">
            <Icon name={night ? 'moon' : 'sun'} size={28} />
          </span>
          <h1 aria-live="polite">
            {!phase
              ? 'Đang đồng bộ lượt…'
              : room.owner_id && phase.kind === 'vote_result' && pub.dayStep !== 'after'
                ? 'Đếm phiếu'
                : pub.dayStep === 'after' && phase.kind === 'vote_result'
                  ? 'Ngày đã khép lại'
                  : (PHASE_LABEL[phase.kind] ?? phase.kind)}
          </h1>
          <p className="muted">
            {night ? 'Đêm' : 'Ngày'} {pub.day}
          </p>
          <Deadline
            value={phase?.deadline ?? null}
            tick={phase?.kind === 'day_discussion' || phase?.kind === 'day_voting'}
          />
        </div>
        <div className="join__alive" data-alive={myPublic?.alive ?? true}>
          <span className="dot" />
          {myPublic?.alive === false ? 'Bạn đã bị loại · chỉ được theo dõi' : 'Bạn đang còn sống'}
          {myPublic?.chief && ' · Trưởng làng'}
          {myPublic?.alive && !myPublic.canVote && ' · không còn quyền bỏ phiếu'}
        </div>
        {narration && (
          <p className="narrator" role="status">
            {narration}
          </p>
        )}
        {prompt?.kind === 'continue' ? (
          <ContinueCard room={room} game={game} prompt={prompt} snap={snap} nudge={nudge} />
        ) : prompt ? (
          <PromptCard room={room} game={game} prompt={prompt} snap={snap} nudge={nudge} />
        ) : room.owner_id ? null : phase?.kind === 'night_action' ? (
          <div className="remote-game__waiting">
            <Icon name="lock" size={28} />
            <p>Hãy chờ trong im lặng. Nếu đến lượt, hành động bí mật sẽ xuất hiện tại đây.</p>
          </div>
        ) : null}
        {room.practice && myPublic?.alive === false && (
          <NewPractice name={me.name} players={pub.players.length} />
        )}
      </div>
      <div className="play__side">
        {prompt?.kind === 'wolf' && !room.practice && (
          <RemoteChat
            roomId={room.id}
            gameId={game.id}
            channel="wolves"
            members={snap.members}
            canSend
          />
        )}
        {phase?.kind === 'day_discussion' && !room.practice && (
          <RemoteChat
            roomId={room.id}
            gameId={game.id}
            channel="public"
            members={snap.members}
            canSend={canPublicChat}
            isHost={room.owner_id === me.user_id && !!room.owner_id}
          />
        )}
        {phase?.kind === 'vote_result' && game.public_state.voteResult && (
          <section className="remote-notebook" aria-label="Kết quả bỏ phiếu">
            <h2>Kết quả bỏ phiếu</h2>
            <ul>
              {Object.entries(game.public_state.voteResult.tally).map(([memberId, count]) => (
                <li key={memberId}>
                  {snap.members.find((member) => member.id === memberId)?.name ?? 'Người chơi'}:{' '}
                  {count} phiếu
                  <span
                    className="vote-bar"
                    aria-hidden="true"
                    style={cssVars({ '--pct': `${(count / pub.voteResult!.max) * 100}%` })}
                  />
                </li>
              ))}
              <li>Phiếu trắng: {game.public_state.voteResult.abstain}</li>
            </ul>
          </section>
        )}
        {news.length > 0 && (
          <section className="remote-notebook" aria-label="Tin trong làng">
            <h2>Tin trong làng</h2>
            <ul>
              {news.map((entry, i) => (
                <li key={pub.log.length - i}>
                  <span className="muted">{entry.tag}:</span> {entry.text}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
      <div className="play__more">
        <HoldToReveal role={role} />
        {snap.knowledge.length > 0 && (
          <section className="remote-notebook">
            <h2>Sổ riêng</h2>
            <ul>
              {snap.knowledge.map((item) => (
                <li key={item.id}>
                  Ngày {item.day}: {String(item.payload.summary ?? item.kind)}
                </li>
              ))}
            </ul>
          </section>
        )}
        {snap.notices.map((item) => (
          <div className="note-box" role="status" key={item.id}>
            {String(item.payload.summary ?? item.kind)}
          </div>
        ))}
      </div>
    </main>
  )
}
