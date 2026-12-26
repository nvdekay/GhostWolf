/*
 * Quản trò tự động (docs/bot-host.md): quyết định khi nào chuyển bước và chuyển bằng lệnh engine nào.
 * Thuần: không đọc DB hay đồng hồ. `game-command` nạp dữ liệu, gọi hàm ở đây rồi ghi một lần.
 */
import {
  applyCommand,
  currentStep,
  EngineError,
  type Command,
  type GameState,
  type RandomInt,
} from './engine/index.ts'
import {
  aggregateRemoteAction,
  aggregateRemoteVote,
  remoteProjection,
  type PrivateProjection,
  type RemoteProjection,
  type RemoteSettings,
  type RemoteSubmission,
} from './remote.ts'

/** Hạn đã báo cho người chơi cộng độ trễ mạng: lựa chọn gửi sát giờ vẫn kịp tới. */
const GRACE_MS = 1_000
/** Không máy nào gọi suốt từng này sau hạn nghĩa là cả phòng đã vắng mặt. */
const ABSENT_MS = 20_000
export const REOPEN_SECONDS = 20
/** Đủ lựa chọn rồi vẫn chờ để kịp đổi ý. */
const SETTLE_MS = 3_000
const AFK_STREAK = 2
const AFK_WAIT_MS = 10_000
const ROLE_SECONDS = 60
const SEER_RESULT_SECONDS = 15
/** Chặn ván vô tận khi không ai chịu bỏ phiếu. */
const MAX_DAYS = 30

export interface AutoSeats {
  /** Ghế có người thật còn trong phòng. Ghế khác (bot, người đã rời) do bot chơi. */
  humans: ReadonlySet<string>
}

const isSolo = (seats: AutoSeats) => seats.humans.size <= 1
const livingHumans = (s: GameState, seats: AutoSeats) =>
  s.players.filter((p) => p.alive && seats.humans.has(p.id))

/* ───────────── Khi nào ───────────── */

export interface DirectorInput {
  state: GameState
  /** Mốc thời gian tính bằng ms theo giờ server. */
  phase: { kind: string; startedAt: number; notBefore: number; deadline: number | null }
  prompts: { memberId: string; kind: string }[]
  submissions: { memberId: string; at: number; target: string | null }[]
  seats: AutoSeats
  /** Người đã xem vai (bước xác nhận vai). */
  acked: ReadonlySet<string>
  /** Số lượt liên tiếp bị bỏ vì hết giờ. */
  afk: ReadonlyMap<string, number>
  now: number
}

export type Decision =
  /** `until: null`: chờ người chơi, không giới hạn giờ. */
  | { kind: 'wait'; until: number | null }
  | { kind: 'reopen' }
  /** `skipped`: người thật hết giờ mà chưa gửi. */
  | { kind: 'advance'; skipped: string[] }

export function decide(input: DirectorInput): Decision {
  const { state, phase, seats, now } = input
  const confirming = state.status === 'sent'
  const asked = confirming
    ? [...seats.humans]
    : input.prompts.filter((p) => seats.humans.has(p.memberId)).map((p) => p.memberId)
  const sent = new Map(input.submissions.map((row) => [row.memberId, row]))
  const pending = asked.filter((id) => (confirming ? !input.acked.has(id) : !sent.has(id)))

  if (now < phase.notBefore) return { kind: 'wait', until: phase.notBefore }

  if (pending.length > 0) {
    if (phase.deadline === null) return { kind: 'wait', until: null }
    const idle = pending.every((id) => (input.afk.get(id) ?? 0) >= AFK_STREAK)
    const deadline = idle ? Math.min(phase.deadline, phase.startedAt + AFK_WAIT_MS) : phase.deadline
    if (now < deadline + GRACE_MS) return { kind: 'wait', until: deadline + GRACE_MS }
    if (now > phase.deadline + ABSENT_MS) return { kind: 'reopen' }
    return { kind: 'advance', skipped: pending }
  }

  // Lựa chọn chung của nhiều người: cho họ kịp đổi ý; Sói còn bất đồng thì để bàn tới hết giờ.
  const kind = input.prompts[0]?.kind
  if (asked.length > 1 && phase.deadline !== null && (kind === 'vote' || kind === 'wolf')) {
    const rows = asked.map((id) => sent.get(id)!)
    const until =
      kind === 'wolf' && new Set(rows.map((row) => row.target)).size > 1
        ? phase.deadline + GRACE_MS
        : Math.min(phase.deadline, Math.max(...rows.map((row) => row.at)) + SETTLE_MS)
    if (now < until) return { kind: 'wait', until }
  }
  return { kind: 'advance', skipped: [] }
}

/* ───────────── Bằng lệnh nào ───────────── */

function nextCommand(s: GameState, submissions: RemoteSubmission[]): Command {
  if (s.status === 'sent') return { type: 'start' }
  if (s.winner) return { type: 'finish' }
  if (s.effects.length > 0) return aggregateRemoteAction(s, submissions)[0]!
  if (s.phase === 'night')
    return currentStep(s) ? aggregateRemoteAction(s, submissions)[0]! : { type: 'night.end' }
  const day = s.dayState!
  switch (day.step) {
    case 'announce':
      return s.day > MAX_DAYS
        ? { type: 'finish', team: 'none' }
        : { type: 'day.goto', step: 'discuss' }
    case 'discuss':
      return { type: 'day.goto', step: 'vote' }
    case 'after':
      return { type: 'night.start' }
    case 'vote':
      if (!day.result) return aggregateRemoteVote(s, submissions)
      if (day.result.top.length === 1) return { type: 'vote.eliminate', target: day.result.top[0]! }
      return day.voteOnly ? { type: 'vote.skip' } : { type: 'vote.revote' }
  }
}

/** Phương án bỏ lượt khi engine từ chối lựa chọn của người chơi: dữ liệu xấu không được kẹt ván. */
function giveUp(command: Command): Command | null {
  switch (command.type) {
    case 'night.act':
      return {
        type: 'night.act',
        step: command.step,
        stepIndex: command.stepIndex,
        targets: [],
        timeout: true,
      }
    case 'vote.tally':
      return { type: 'vote.skip' }
    case 'effect.resolve':
      return { ...command, target: null }
    default:
      return null
  }
}

/** Bước không cần ai làm gì hay xem gì: đi luôn trong cùng lần ghi. */
function passThrough(s: GameState, seats: AutoSeats): boolean {
  if (s.status !== 'playing' || s.winner || s.effects.length > 0) return false
  if (s.phase === 'night') return !currentStep(s)
  const watching = livingHumans(s, seats).length === 0
  if (s.day > MAX_DAYS) return false
  // Chơi một mình: tin sáng và nút "Vào bỏ phiếu" nằm chung một màn hình.
  if (s.dayState!.step === 'announce') return watching || isSolo(seats)
  return s.dayState!.step === 'discuss' && watching
}

export interface AutoStep {
  /** Mọi trạng thái đã đi qua, cuối cùng là trạng thái mới. */
  states: GameState[]
  /** Mã lỗi engine khi phải bỏ lượt thay người chơi (chỉ để ghi log). */
  rejected: string | null
}

export function autoStep(
  state: GameState,
  submissions: RemoteSubmission[],
  seats: AutoSeats,
  randomInt: RandomInt,
): AutoStep {
  const states: GameState[] = []
  let rejected: string | null = null
  let current = state
  let rows = submissions
  do {
    const command = nextCommand(current, rows)
    try {
      current = applyCommand(current, command, { randomInt })
    } catch (error) {
      const fallback = error instanceof EngineError ? giveUp(command) : null
      if (!fallback) throw error
      rejected = (error as EngineError).code
      current = applyCommand(current, fallback, { randomInt })
    }
    states.push(current)
    rows = []
  } while (passThrough(current, seats))
  return { states, rejected }
}

/* ───────────── Người chơi thấy gì ───────────── */

export interface AutoProjection extends RemoteProjection {
  /** Giấu số prompt và hạn khỏi remote_phases (ai trong phòng cũng đọc được bảng đó). */
  hidden: boolean
  /** Không chuyển bước trước khi hết khoảng này. */
  minMs: number
}

const CONTINUE_PAYLOAD = { title: '', instructions: '', min: 0, max: 0, targets: [] }

function minimumMs(
  s: GameState,
  view: RemoteProjection,
  seats: AutoSeats,
  randomInt: RandomInt,
): number {
  if (s.status !== 'playing') return 0
  const solo = isSolo(seats)
  const watching = livingHumans(s, seats).length === 0
  if (s.winner) return solo || watching ? 2_500 : 4_000
  const between = (min: number, max: number) => min + randomInt(max - min)
  switch (view.kind) {
    case 'night_action':
      if (watching) return 800
      // Phòng nhóm: mọi bước đêm đều có mức sàn như nhau, để bước ngắn không tố cáo ai là bot.
      if (!solo) return between(4_000, 9_000)
      return view.prompts.some((p) => seats.humans.has(p.memberId)) ? 0 : between(900, 1_800)
    case 'effect_resolution':
      return view.prompts.some((p) => seats.humans.has(p.memberId)) ? 0 : 1_500
    case 'day_announcement':
      return 6_000
    case 'day_voting':
      return watching ? 2_000 : 0
    case 'vote_result':
      if (s.dayState?.step === 'after') return solo || watching ? 1_500 : 4_000
      return watching ? 1_500 : solo ? 0 : 6_000
    default:
      return 0
  }
}

/**
 * Như `remoteProjection` nhưng cho phòng không có quản trò. Nhận cả các trạng thái trung gian:
 * Sổ riêng và thông báo đọc từ `night.actions`, mà `night.end` trong cùng lần ghi đã xóa mất.
 */
export function autoProjection(
  states: GameState[],
  settings: RemoteSettings,
  seats: AutoSeats,
  randomInt: RandomInt,
): AutoProjection {
  const views = states.map((s) => remoteProjection(s, settings))
  const state = states.at(-1)!
  const view = views.at(-1)!
  const merge = (pickRows: (v: RemoteProjection) => PrivateProjection[]) => [
    ...new Map(
      views.flatMap(pickRows).map((row) => [`${row.memberId}:${row.kind}:${row.day}`, row]),
    ).values(),
  ]
  const solo = isSolo(seats)
  const living = state.status === 'playing' && !state.winner ? livingHumans(state, seats) : []
  const asksToContinue =
    view.kind === 'day_discussion' ||
    (solo && view.kind === 'vote_result' && state.dayState?.step === 'vote')
  const prompts = asksToContinue
    ? living.map((p) => ({ memberId: p.id, kind: 'continue', payload: CONTINUE_PAYLOAD }))
    : view.prompts
  const requiredCount = prompts.filter((p) => seats.humans.has(p.memberId)).length
  const seconds =
    view.kind === 'role_confirmation'
      ? ROLE_SECONDS
      : prompts[0]?.kind === 'seer_result'
        ? SEER_RESULT_SECONDS
        : view.durationSeconds
  return {
    ...view,
    prompts,
    // Người vừa chết vẫn có thể còn lượt (phát súng Thợ săn): còn người phải chờ thì phải có hạn.
    durationSeconds:
      solo || (living.length === 0 && requiredCount === 0 && state.status !== 'sent')
        ? null
        : seconds,
    requiredCount,
    knowledge: merge((v) => v.knowledge),
    notices: merge((v) => v.notices),
    hidden: view.kind === 'night_action',
    minMs: minimumMs(state, view, seats, randomInt),
  }
}
