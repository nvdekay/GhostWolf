/* Phần giao diện của quản trò tự động không cần trình duyệt: lời dẫn, bộ vai, thứ tự gọi. */
import { describe, expect, it } from 'vitest'
import { publicView, suggestCounts, MAX_PLAYERS } from '@engine'
import { deckFor, startLabel, withoutVillagers } from '@/features/auto/deck'
import { narrate, type NarrationInput } from '@/features/auto/narration'
import { callerRank } from '@/features/auto/useDirector'
import { act, run, startedGame } from './helpers'

const base = startedGame(['wolf', 'wolf', 'seer', 'villager', 'villager', 'villager'])
const say = (patch: Partial<NarrationInput>) =>
  narrate({
    pub: publicView(base),
    phase: 'night_action',
    prompt: null,
    submitted: false,
    alive: true,
    solo: false,
    ...patch,
  })

describe('lời dẫn', () => {
  it('ban đêm không nói vai nào đang được gọi', () => {
    const lines = [
      say({}),
      say({ alive: false }),
      ...['wolf', 'seer', 'guard', 'witch', 'cupid'].map((kind) =>
        say({ prompt: { kind, min: 1, max: kind === 'cupid' ? 2 : 1 } }),
      ),
    ]
    for (const line of lines) expect(line).not.toMatch(/Sói|Tiên tri|Bảo vệ|Phù thủy|Cupid/)
    expect(say({ prompt: { kind: 'cupid', min: 2, max: 2 } })).toContain('2 người')
  })

  it('trời sáng nói đúng người bị loại', () => {
    const night = act(act(base, 'wolf', { targets: ['p3'] }), 'seer', { targets: ['p0'] })
    const pub = publicView(run(night, { type: 'night.end' }))
    const name = base.players[3]!.name
    expect(say({ pub, phase: 'day_discussion', solo: true })).toContain(`${name} đã bị loại`)
    expect(say({ pub: { ...pub, announcements: [] }, phase: 'day_discussion' })).toContain(
      'không ai bị loại',
    )
  })
})

describe('bộ vai', () => {
  it('mọi cỡ phòng: gợi ý đi qua phần tự chỉnh vẫn y nguyên và hợp lệ', () => {
    for (let n = 4; n <= MAX_PLAYERS; n++) {
      const suggested = suggestCounts(n).counts
      const deck = deckFor(withoutVillagers(suggested), n)
      expect(deck.problem, String(n)).toBeNull()
      expect(deck.counts.villager ?? 0).toBe(suggested.villager ?? 0)
    }
  })

  it('thừa thẻ thì báo lỗi, không cho bắt đầu', () => {
    expect(deckFor({ wolf: 1, seer: 1, guard: 1, witch: 1, hunter: 1 }, 4).problem).toBeTruthy()
  })
})

it('nút Bắt đầu nói rõ đang thiếu gì', () => {
  const m = (name: string, ready = true) => ({ name, ready })
  const four = ['A', 'B', 'C'].map((name) => m(name))
  expect(startLabel(four, null)).toEqual(['Còn thiếu 1 người', false])
  expect(startLabel([...four, m('Dũng', false)], null)).toEqual(['Chờ Dũng sẵn sàng', false])
  expect(startLabel([...four, m('D')], 'sai')).toEqual(['Bộ vai chưa hợp lệ', false])
  expect(startLabel([...four, m('D')], null)).toEqual(['Bắt đầu · 4 người', true])
})

it('máy gọi chính là người thật online ngồi ghế nhỏ nhất', () => {
  const row = (id: string, seat: number, bot = false, status = 'active') => ({
    id,
    seat,
    bot,
    status,
  })
  const members = [row('bot', 1, true), row('left', 2, false, 'left'), row('b', 4), row('a', 3)]
  expect(callerRank(members, new Set(['a', 'b']), 'b')).toBe(1)
  expect(callerRank(members, new Set(['b']), 'b')).toBe(0)
  // Presence chưa kịp báo chính mình.
  expect(callerRank(members, new Set(), 'a')).toBe(0)
})
