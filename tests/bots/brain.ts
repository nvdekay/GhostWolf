/*
 * "Bộ não" của bot: chọn một lệnh hợp lệ ngẫu nhiên cho trạng thái hiện tại.
 * Thuần và có seed nên mọi ván lỗi đều chạy lại được đúng y như cũ.
 */
import {
  availableTargets,
  currentStep,
  eligibleVoters,
  stepActors,
  stepInfo,
  voteCandidates,
  votingChief,
  witchCanHeal,
  type Command,
  type GameState,
} from '../../supabase/functions/_shared/engine/index.ts'
import type { PromptPayload, RemoteSubmission } from '../../supabase/functions/_shared/remote.ts'

export type Rng = (max: number) => number

/** mulberry32: đủ tốt cho test, tái lập được theo seed. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0
  return (max) => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 0x100000000) * max)
  }
}

export const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[rng(xs.length)]!
export const chance = (rng: Rng, percent: number) => rng(100) < percent

export function sample<T>(rng: Rng, xs: readonly T[], n: number): T[] {
  const pool = [...xs]
  const out: T[] = []
  while (out.length < n && pool.length) out.push(pool.splice(rng(pool.length), 1)[0]!)
  return out
}

/** Quản trò nhập mọi thứ trên một máy (chơi cùng phòng). */
export function hostMove(s: GameState, rng: Rng): Command {
  if (s.winner) return { type: 'finish' }
  const effect = s.effects[0]
  if (effect) {
    const targets = s.players.filter((p) => p.alive)
    const target = targets.length && chance(rng, 75) ? pick(rng, targets).id : null
    return { type: 'effect.resolve', effectId: effect.id, target }
  }
  if (s.phase === 'night') return nightMove(s, rng)
  const day = s.dayState!
  if (day.step === 'announce') return { type: 'day.goto', step: 'discuss' }
  if (day.step === 'discuss') return { type: 'day.goto', step: 'vote' }
  if (day.step === 'after') return { type: 'night.start' }
  if (!day.result) {
    const candidates = voteCandidates(s)
    if (!candidates.length || chance(rng, 5)) return { type: 'vote.skip' }
    const votes: Record<string, number> = {}
    let chiefVote: string | null = null
    for (const voter of eligibleVoters(s)) {
      if (chance(rng, 15)) continue
      const target = pick(rng, candidates).id
      votes[target] = (votes[target] ?? 0) + 1
      if (votingChief(s)?.id === voter.id) chiefVote = target
    }
    return Object.keys(votes).length
      ? { type: 'vote.tally', votes, chiefVote }
      : { type: 'vote.skip' }
  }
  if (chance(rng, 5)) return { type: 'vote.clear' }
  if (day.result.top.length > 1) {
    if (chance(rng, 40)) return { type: 'vote.revote' }
    if (chance(rng, 30)) return { type: 'vote.skip' }
  }
  return { type: 'vote.eliminate', target: pick(rng, day.result.top), reason: 'Bot quyết định' }
}

function nightMove(s: GameState, rng: Rng): Command {
  const step = currentStep(s)
  if (!step) return { type: 'night.end' }
  const base = { step, stepIndex: s.night!.step }
  if (step === 'seer' && s.night!.actions.seer) return { type: 'night.sleep', ...base }
  if (!stepActors(s, step).length) return { type: 'night.act', ...base }
  if (chance(rng, 3)) return { type: 'night.act', ...base, timeout: true }
  if (step === 'witch') {
    const targets = availableTargets(s, step, 'poison')
    return {
      type: 'night.act',
      ...base,
      heal: witchCanHeal(s) && chance(rng, 50),
      poison: s.witch.poison && chance(rng, 35) ? pick(rng, targets).id : null,
    }
  }
  const [min, max] = stepInfo(s, step).pick
  const targets = availableTargets(s, step).map((p) => p.id)
  const lo = Math.min(min, targets.length)
  const hi = Math.min(max, targets.length)
  return { type: 'night.act', ...base, targets: sample(rng, targets, lo + rng(hi - lo + 1)) }
}

/** Người chơi từ xa: chỉ biết prompt của chính mình, giống hệt máy thật. */
export function answerPrompt(
  kind: string,
  payload: PromptPayload,
  rng: Rng,
): RemoteSubmission['payload'] {
  const ids = payload.targets.map((t) => t.id)
  if (kind === 'witch')
    return {
      targets: [],
      heal: !!payload.healAvailable && chance(rng, 50),
      poison: payload.poisonAvailable && ids.length && chance(rng, 35) ? pick(rng, ids) : null,
    }
  const hi = Math.min(payload.max, ids.length)
  const lo = Math.min(payload.min, hi)
  // Hành động tùy chọn (phiếu, bắn, bảo vệ): phần lớn là có chọn.
  const n = chance(rng, 85) ? hi : lo
  return { targets: sample(rng, ids, n) }
}

/** Kiểm tra giống `submit_remote_action` trong Postgres; trả về mã lỗi hoặc null. */
export function submitProblem(
  kind: string,
  payload: PromptPayload,
  answer: RemoteSubmission['payload'],
): string | null {
  const targets = answer.targets ?? []
  if (targets.length < payload.min || targets.length > payload.max) return 'PICK_COUNT'
  if (targets.some((id) => !payload.targets.some((t) => t.id === id))) return 'BAD_TARGET'
  if (kind !== 'witch') return null
  if (answer.heal && !payload.healAvailable) return 'NO_HEAL'
  if (answer.poison && !payload.poisonAvailable) return 'NO_POISON'
  if (answer.poison && !payload.targets.some((t) => t.id === answer.poison)) return 'BAD_TARGET'
  return null
}
