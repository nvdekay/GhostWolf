/*
 * Khoảnh khắc đáng có hiệu ứng, suy ra bằng cách so hai bản dữ liệu CÔNG KHAI liên tiếp.
 * Cố ý không nhận vai, prompt hay Sổ riêng: tiếng động/hình ảnh không bao giờ lộ được bí mật.
 */
import type { PublicState } from '@engine'

export type Moment =
  | { kind: 'night'; day: number }
  | { kind: 'dawn'; day: number; deaths: string[] }
  | { kind: 'death'; deaths: string[] }
  | { kind: 'votes' }
  | { kind: 'result'; winners: string[] }

const order = (p: PublicState) =>
  p.status === 'ended'
    ? Infinity
    : p.status === 'playing'
      ? p.day * 2 + (p.phase === 'day' ? 1 : 0)
      : 0

/** null: không có gì mới, hoặc quản trò vừa hoàn tác/reset (đi lùi thì không diễn lại). */
export function momentOf(prev: PublicState, next: PublicState): Moment | null {
  if (order(next) < order(prev)) return null
  if (next.status === 'ended')
    return prev.status === 'ended' ? null : { kind: 'result', winners: next.result?.winners ?? [] }
  if (next.status !== 'playing') return null

  const wasAlive = new Set(prev.players.filter((p) => p.alive).map((p) => p.id))
  const deaths = next.players.filter((p) => !p.alive && wasAlive.has(p.id)).map((p) => p.id)
  if (order(next) > order(prev))
    return next.phase === 'night'
      ? { kind: 'night', day: next.day }
      : { kind: 'dawn', day: next.day, deaths }
  if (deaths.length) return { kind: 'death', deaths }
  if (next.voteResult && !prev.voteResult) return { kind: 'votes' }
  return null
}
