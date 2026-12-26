/* Bộ vai chủ phòng tự chỉnh: Dân làng luôn tự lấp cho đủ số người. */
import { deckProblem, MIN_PLAYERS, suggestCounts, type Counts } from '@engine'
import type { MemberRow } from '@/services/types'

/** `custom`: số thẻ từng vai trừ Dân làng; null là dùng gợi ý. */
export function deckFor(custom: Counts | null, players: number) {
  if (!custom) return { counts: suggestCounts(players).counts, problem: null }
  const special = Object.values(custom).reduce((sum, n) => sum + n, 0)
  const counts: Counts = { ...custom, villager: Math.max(0, players - special) }
  return { counts, problem: deckProblem(counts, players, []) }
}

export function withoutVillagers(counts: Counts): Counts {
  const rest = { ...counts }
  delete rest.villager
  return rest
}

/** Nút Bắt đầu luôn nói rõ đang thiếu gì thay vì chỉ mờ đi. */
export function startLabel(
  members: Pick<MemberRow, 'name' | 'ready'>[],
  deckProblem: string | null,
): [string, boolean] {
  if (members.length < MIN_PLAYERS)
    return [`Còn thiếu ${MIN_PLAYERS - members.length} người`, false]
  const waiting = members.filter((m) => !m.ready)
  if (waiting.length === 1) return [`Chờ ${waiting[0]!.name} sẵn sàng`, false]
  if (waiting.length) return [`Chờ ${waiting.length} người sẵn sàng`, false]
  if (deckProblem) return ['Bộ vai chưa hợp lệ', false]
  return [`Bắt đầu · ${members.length} người`, true]
}
