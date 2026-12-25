/*
 * Bot lấp chỗ trống trong phòng từ xa. Bot chơi công bằng: đầu vào chỉ là prompt và Sổ riêng
 * của chính nó, đúng những gì một người chơi cùng vai nhìn thấy — không bao giờ nhận GameState.
 */
import type { RandomInt } from './engine/index.ts'
import type { PromptPayload, RemoteSubmission } from './remote.ts'

export interface BotPrompt {
  memberId: string
  kind: string
  payload: PromptPayload
}

/** Một dòng `private_knowledge`. */
export interface BotKnowledge {
  memberId: string
  kind: string
  payload: Record<string, unknown>
}

interface Memory {
  /** Đồng đội Sói và người yêu: không hại. */
  friends: Set<string>
  /** Kết quả soi của chính Tiên tri. */
  wolves: Set<string>
  cleared: Set<string>
}

function recall(memberId: string, knowledge: BotKnowledge[]): Memory {
  const memory: Memory = { friends: new Set(), wolves: new Set(), cleared: new Set() }
  for (const { payload, ...row } of knowledge) {
    if (row.memberId !== memberId) continue
    if (row.kind === 'lover') memory.friends.add(String(payload.partnerId))
    if (row.kind === 'wolf_pack')
      for (const id of payload.memberIds as string[]) memory.friends.add(id)
    if (row.kind === 'seer')
      (payload.wolf ? memory.wolves : memory.cleared).add(String(payload.targetId))
  }
  return memory
}

/** Mục tiêu được nhiều người chọn nhất; hòa thì chọn ngẫu nhiên. */
function mostPicked(ids: string[], randomInt: RandomInt): string {
  const count = (id: string) => ids.filter((x) => x === id).length
  const max = Math.max(...ids.map(count))
  const top = [...new Set(ids)].filter((id) => count(id) === max)
  return top[randomInt(top.length)]!
}

/**
 * Lựa chọn của các bot còn thiếu trong lượt. `submitted` chỉ dùng cho lượt Sói: cả bầy thấy và
 * bàn với nhau, nên bot theo mục tiêu của người thật thay vì làm hòa phiếu.
 */
export function botSubmissions(
  prompts: BotPrompt[],
  submitted: RemoteSubmission[],
  knowledge: BotKnowledge[],
  randomInt: RandomInt,
): RemoteSubmission[] {
  const pick = (ids: string[]) => ids[randomInt(ids.length)]!
  const chance = (percent: number) => randomInt(100) < percent
  const packPicks = submitted.flatMap((row) => row.payload.targets?.slice(0, 1) ?? [])

  return prompts.map(({ memberId, kind, payload }) => {
    const { friends, wolves, cleared } = recall(memberId, knowledge)
    const all = payload.targets.map((target) => target.id)
    const others = all.filter((id) => id !== memberId)
    const strangers = others.filter((id) => !friends.has(id))
    const answer = (targets: string[]) => ({ memberId, payload: { targets } })
    const one = (ids: string[]) => answer(ids.length ? [pick(ids)] : [])

    switch (kind) {
      case 'wolf': {
        const target = packPicks.length
          ? mostPicked(packPicks, randomInt)
          : pick(strangers.length ? strangers : all)
        if (!packPicks.length && target) packPicks.push(target)
        return answer(target ? [target] : [])
      }
      case 'vote':
      case 'hunter': {
        const known = strangers.filter((id) => wolves.has(id))
        return one(known.length ? known : strangers.filter((id) => !cleared.has(id)))
      }
      case 'seer': {
        const unknown = others.filter((id) => !wolves.has(id) && !cleared.has(id))
        return one(unknown.length ? unknown : others)
      }
      case 'witch': {
        const victim = payload.wolfVictim?.id
        const heal =
          !!payload.healAvailable &&
          !!victim &&
          (victim === memberId || friends.has(victim) || chance(60))
        const poisonable = strangers.filter((id) => id !== victim)
        const poison =
          payload.poisonAvailable && !heal && poisonable.length && chance(20)
            ? pick(poisonable)
            : null
        return { memberId, payload: { targets: [], heal, poison } }
      }
      case 'whitewolf':
        return one(chance(50) ? others : [])
      case 'succession':
        return one(others.filter((id) => !wolves.has(id)))
      default: {
        // Cupid, Bảo vệ, Người thổi sáo; `seer_result` có max = 0 nên chỉ xác nhận đã xem.
        const pool = [...all]
        const targets: string[] = []
        while (targets.length < payload.max && pool.length)
          targets.push(pool.splice(randomInt(pool.length), 1)[0]!)
        return answer(targets)
      }
    }
  })
}
