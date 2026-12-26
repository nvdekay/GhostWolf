/* Quản trò tự động: khi nào chuyển bước, chuyển bằng lệnh nào, và người chơi thấy gì. */
import { describe, expect, it } from 'vitest'
import { applyCommand, suggestCounts, type GameState, type RandomInt } from '@engine'
import { botSubmissions, type BotKnowledge } from '@shared/bots.ts'
import {
  autoProjection,
  autoStep,
  decide,
  type AutoProjection,
  type DirectorInput,
} from '@shared/director.ts'
import { DEFAULT_REMOTE_SETTINGS, type RemoteSubmission } from '@shared/remote.ts'
import { answerPrompt, chance, seeded, submitProblem } from '../bots/brain'
import { violations } from '../bots/invariants'
import { act, run, startedGame } from './helpers'

const settings = { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' as const }
const seats = (...ids: string[]) => ({ humans: new Set(ids) })
const zero: RandomInt = () => 0
const project = (s: GameState | GameState[], ids: string[], rng = zero) =>
  autoProjection(Array.isArray(s) ? s : [s], settings, seats(...ids), rng)
const step = (s: GameState, rows: RemoteSubmission[], ids: string[]) =>
  autoStep(s, rows, seats(...ids), zero)
const last = (xs: GameState[]) => xs.at(-1)!

const base = startedGame(['wolf', 'wolf', 'seer', 'villager', 'villager', 'villager'])
const day = (g = base) =>
  run(
    act(act(g, 'wolf', { targets: ['p3'] }), 'seer', { targets: ['p0'] }),
    { type: 'night.end' },
    { type: 'day.goto', step: 'discuss' },
  )
const voting = (g = base) => run(day(g), { type: 'day.goto', step: 'vote' })

describe('decide', () => {
  const T = 1_000_000
  const at = (patch: Partial<DirectorInput>, now: number) =>
    decide({
      state: base,
      phase: { kind: 'night_action', startedAt: T, notBefore: T + 5_000, deadline: T + 45_000 },
      prompts: [
        { memberId: 'p0', kind: 'wolf' },
        { memberId: 'p1', kind: 'wolf' },
      ],
      submissions: [],
      seats: seats('p0', 'p1', 'p2'),
      acked: new Set(),
      afk: new Map(),
      now,
      ...patch,
    })
  const sent = (memberId: string, target: string | null, offset = 0) => ({
    memberId,
    target,
    at: T + offset,
  })

  it('chờ mức sàn kể cả khi mọi người đã gửi, hoặc lượt chỉ có bot', () => {
    const wait = { kind: 'wait', until: T + 5_000 }
    expect(at({ submissions: [sent('p0', 'p3'), sent('p1', 'p3')] }, T + 4_000)).toEqual(wait)
    expect(at({ seats: seats('p2') }, T + 4_000)).toEqual(wait)
    expect(at({ seats: seats('p2') }, T + 5_000)).toEqual({ kind: 'advance', skipped: [] })
  })

  it('hết hạn thì bỏ lượt đúng người chưa gửi, sau khoảng đệm mạng', () => {
    const submissions = [sent('p0', 'p3')]
    expect(at({ submissions }, T + 45_500)).toEqual({ kind: 'wait', until: T + 46_000 })
    expect(at({ submissions }, T + 46_000)).toEqual({ kind: 'advance', skipped: ['p1'] })
  })

  it('cả phòng vắng mặt thì mở lại, không bỏ lượt ai', () => {
    expect(at({}, T + 65_001)).toEqual({ kind: 'reopen' })
    // Đã gửi đủ từ trước thì cứ đi tiếp.
    const submissions = [sent('p0', 'p3'), sent('p1', 'p3')]
    expect(at({ submissions }, T + 900_000)).toEqual({ kind: 'advance', skipped: [] })
  })

  it('không có hạn (chơi một mình) thì chờ mãi', () => {
    const phase = { kind: 'night_action', startedAt: T, notBefore: T, deadline: null }
    expect(at({ phase, seats: seats('p0') }, T + 9e9)).toEqual({ kind: 'wait', until: null })
  })

  it('Sói đồng lòng thì chờ thêm 3 giây, bất đồng thì để bàn tới hết giờ', () => {
    const agree = [sent('p0', 'p3', 8_000), sent('p1', 'p3', 10_000)]
    expect(at({ submissions: agree }, T + 12_000)).toEqual({ kind: 'wait', until: T + 13_000 })
    expect(at({ submissions: agree }, T + 13_000)).toEqual({ kind: 'advance', skipped: [] })
    const split = [sent('p0', 'p3', 8_000), sent('p1', 'p4', 10_000)]
    expect(at({ submissions: split }, T + 30_000)).toEqual({ kind: 'wait', until: T + 46_000 })
    expect(at({ submissions: split }, T + 46_000)).toEqual({ kind: 'advance', skipped: [] })
  })

  it('chỉ còn người AFK nhiều lượt thì rút ngắn; có người khác chưa gửi thì không', () => {
    const afk = new Map([['p1', 2]])
    const submissions = [sent('p0', 'p3')]
    expect(at({ afk, submissions }, T + 11_000)).toEqual({ kind: 'advance', skipped: ['p1'] })
    expect(at({ afk }, T + 11_000).kind).toBe('wait')
    expect(at({ afk: new Map([['p1', 1]]), submissions }, T + 11_000).kind).toBe('wait')
  })

  it('xem vai: chờ người thật, không chờ bot hay người đã rời', () => {
    const state = { ...base, status: 'sent' as const }
    const phase = { kind: 'role_confirmation', startedAt: T, notBefore: T, deadline: T + 60_000 }
    const input = { state, phase, prompts: [], seats: seats('p0', 'p2') }
    expect(at({ ...input, acked: new Set(['p0']) }, T + 5).kind).toBe('wait')
    expect(at({ ...input, acked: new Set(['p0', 'p2']) }, T + 5).kind).toBe('advance')
    expect(at(input, T + 61_000)).toEqual({ kind: 'advance', skipped: ['p0', 'p2'] })
  })
})

describe('autoStep', () => {
  it('bước đêm cuối gộp luôn trời sáng; chơi một mình vào thẳng thảo luận', () => {
    const g = act(base, 'wolf', { targets: ['p3'] })
    const seen = run(g, { type: 'night.act', step: 'seer', stepIndex: 1, targets: ['p0'] })
    const group = last(step(seen, [], ['p4', 'p5']).states)
    expect(group.dayState?.step).toBe('announce')
    expect(last(step(seen, [], ['p4']).states).dayState?.step).toBe('discuss')
    // Không còn người thật nào sống: bỏ qua thảo luận.
    expect(last(step(seen, [], ['p3', 'p9']).states).dayState?.step).toBe('vote')
  })

  it('hòa lần đầu bầu lại giữa người hòa, hòa lần hai không ai bị loại', () => {
    const tie = [
      { memberId: 'p0', payload: { targets: ['p1'] } },
      { memberId: 'p1', payload: { targets: ['p0'] } },
    ]
    let g = last(step(voting(), tie, ['p4', 'p5']).states)
    expect(g.dayState?.result?.top.sort()).toEqual(['p0', 'p1'])
    g = last(step(g, [], ['p4', 'p5']).states)
    expect(g.dayState?.voteOnly?.sort()).toEqual(['p0', 'p1'])
    g = last(step(last(step(g, tie, ['p4', 'p5']).states), [], ['p4', 'p5']).states)
    expect(g.dayState?.step).toBe('after')
    expect(g.players.filter((p) => !p.alive).map((p) => p.id)).toEqual(['p3'])
  })

  it('không ai bầu thì không loại ai; một người cao phiếu nhất thì bị loại', () => {
    expect(last(step(voting(), [], ['p4', 'p5']).states).dayState?.step).toBe('after')
    const row = [{ memberId: 'p4', payload: { targets: ['p0'] } }]
    const counted = last(step(voting(), row, ['p4', 'p5']).states)
    expect(last(step(counted, [], ['p4', 'p5']).states).players[0]!.alive).toBe(false)
  })

  it('lựa chọn bị engine từ chối thì bỏ lượt, không kẹt ván', () => {
    const own = [{ memberId: 'p0', payload: { targets: ['p1'] } }]
    const res = step(base, own, ['p0', 'p1'])
    expect(res.rejected).toBe('BAD_TARGET')
    expect(last(res.states).night!.step).toBe(1)
    const ghost = [{ memberId: 'p4', payload: { targets: ['p3'] } }]
    expect(last(step(voting(), ghost, ['p4', 'p5']).states).dayState?.step).toBe('after')
  })

  it('quá 30 ngày thì kết thúc không phân thắng bại', () => {
    const dawn = run(act(act(base, 'wolf', { targets: ['p3'] }), 'seer', { targets: ['p0'] }), {
      type: 'night.end',
    })
    const g = last(step({ ...dawn, day: 31 }, [], ['p4', 'p5']).states)
    expect(g.status).toBe('ended')
    expect(g.winner?.team).toBe('none')
  })
})

describe('autoProjection', () => {
  it('mọi bước đêm đều bị che, kể cả khi vai đã chết', () => {
    const night = project(base, ['p0', 'p2'])
    expect(night).toMatchObject({ kind: 'night_action', hidden: true, durationSeconds: 45 })
    expect(project(day(), ['p0', 'p2']).hidden).toBe(false)
  })

  it('phòng nhóm: bước của bot, của người và của vai đã chết cùng mức sàn', () => {
    const floors = (g: GameState, ids: string[]) =>
      Array.from({ length: 200 }, (_, i) => project(g, ids, seeded(i)).minMs)
    const human = floors(base, ['p0', 'p2'])
    expect(human).toEqual(floors(base, ['p2', 'p3']))
    const dead = structuredClone(base)
    dead.players[2]!.alive = false
    dead.night!.step = 1
    expect(floors(dead, ['p0', 'p3'])).toEqual(human)
    expect(Math.min(...human)).toBeGreaterThanOrEqual(4_000)
    expect(Math.max(...human)).toBeLessThan(9_000)
  })

  it('chơi một mình: không hạn giờ, không bắt chờ ở lượt của mình', () => {
    expect(project(base, ['p0'])).toMatchObject({ durationSeconds: null, minMs: 0 })
    expect(project(base, ['p3']).minMs).toBeLessThan(2_000)
    const talk = project(day(), ['p4'])
    expect(talk.prompts).toEqual([
      { memberId: 'p4', kind: 'continue', payload: expect.objectContaining({ min: 0, max: 0 }) },
    ])
  })

  it('mọi người thật đã chết nhưng Thợ săn còn phát súng: vẫn có hạn để không ai chờ mãi', () => {
    const g = startedGame(['wolf', 'hunter', 'villager', 'villager', 'villager', 'villager'])
    const dead = run(act(g, 'wolf', { targets: ['p1'] }), { type: 'night.end' })
    dead.players[2]!.alive = false
    const view = project(dead, ['p1', 'p2'])
    expect(view.kind).toBe('effect_resolution')
    expect(view.prompts.map((p) => p.memberId)).toEqual(['p1'])
    expect(view.durationSeconds).toBeGreaterThan(0)
  })

  it('thảo luận nhóm: chỉ hỏi và chỉ đếm người thật còn sống', () => {
    const talk = project(day(), ['p3', 'p4', 'p5'])
    expect(talk.prompts.map((p) => p.memberId)).toEqual(['p4', 'p5'])
    expect(talk).toMatchObject({ requiredCount: 2, durationSeconds: 300 })
  })

  it('người bị mê hoặc ở bước cuối vẫn nhận thông báo dù night.end nằm cùng lần ghi', () => {
    const g = startedGame(['wolf', 'piper', 'villager', 'villager', 'villager', 'villager'])
    const bitten = act(g, 'wolf', { targets: ['p2'] })
    const rows = [{ memberId: 'p1', payload: { targets: ['p3', 'p4'] } }]
    const res = step(bitten, rows, ['p3', 'p4'])
    expect(last(res.states).phase).toBe('day')
    const view = project(res.states, ['p3', 'p4'])
    expect(view.notices.map((n) => n.memberId).sort()).toEqual(['p3', 'p4'])
  })
})

/** Phần của Edge Function, chạy trong bộ nhớ với đồng hồ giả. */
function simulate(seed: number) {
  const rng = seeded(seed)
  const n = 4 + (seed % 27)
  const full = ['wolf', 'whitewolf', 'cupid', 'guard', 'witch', 'seer', 'piper', 'hunter', 'idiot']
  const roles =
    seed % 3 === 0
      ? [...full, 'tanner', ...Array<string>(seed % 5).fill('villager')]
      : Object.entries(suggestCounts(n).counts).flatMap(([id, c]) => Array<string>(c).fill(id))
  const humans = new Set(roles.map((_, i) => 'p' + i).filter(() => chance(rng, 45)))
  humans.add('p0')
  let now = 1_000_000
  let state: GameState = { ...startedGame(roles, { chief: false }), status: 'playing' }
  let view: AutoProjection = autoProjection([state], settings, { humans }, rng)
  let phase = { startedAt: now, notBefore: now + view.minMs, deadline: null as number | null }
  if (view.durationSeconds !== null) phase.deadline = now + view.durationSeconds * 1000
  const book = new Map<string, BotKnowledge>()
  const afk = new Map<string, number>()
  let rows: (RemoteSubmission & { at: number })[] = []
  let entered = now

  for (let turn = 0; state.status !== 'ended'; turn++) {
    // Có từ hai người thật mà còn người phải làm gì đó thì bắt buộc có hạn.
    if (humans.size > 1 && view.requiredCount > 0)
      expect(phase.deadline, `seed ${seed} chờ mãi ở ${view.kind}`).not.toBeNull()
    expect(turn, `seed ${seed} không kết thúc`).toBeLessThan(6_000)
    if (humans.size > 1 && chance(rng, 1)) humans.delete([...humans][rng(humans.size)]!)
    for (const row of view.knowledge) book.set(`${row.memberId}:${row.kind}:${row.day}`, row)
    for (const prompt of view.prompts) {
      const done = rows.some((row) => row.memberId === prompt.memberId)
      // Một mình thì không có hạn nên phải trả lời; có nhóm thì đôi khi AFK.
      if (done || !humans.has(prompt.memberId)) continue
      if (phase.deadline !== null && (now > phase.deadline || chance(rng, 60))) continue
      const payload = answerPrompt(prompt.kind, prompt.payload, rng)
      expect(submitProblem(prompt.kind, prompt.payload, payload)).toBeNull()
      rows.push({ memberId: prompt.memberId, payload, at: now })
      afk.delete(prompt.memberId)
    }
    const decision = decide({
      state,
      phase: { kind: view.kind, ...phase },
      prompts: view.prompts,
      submissions: rows.map((row) => ({ ...row, target: row.payload.targets?.[0] ?? null })),
      seats: { humans },
      acked: new Set(),
      afk,
      now,
    })
    if (decision.kind === 'wait') {
      expect(decision.until ?? Infinity).toBeGreaterThan(now)
      now += chance(rng, 1) ? 90_000 : 1_500
      // Có người online và đã quá hạn thì không được đứng yên.
      expect(now - entered, `seed ${seed} kẹt ở ${view.kind}`).toBeLessThan(3_600_000)
      continue
    }
    if (decision.kind === 'reopen') {
      phase = { ...phase, deadline: now + 20_000 }
      continue
    }
    for (const id of decision.skipped) afk.set(id, (afk.get(id) ?? 0) + 1)
    const missing = view.prompts.filter((p) => !rows.some((row) => row.memberId === p.memberId))
    const bots = missing.filter((p) => !decision.skipped.includes(p.memberId))
    const all: RemoteSubmission[] = [
      ...rows,
      ...decision.skipped.map((memberId) => ({
        memberId,
        payload: { targets: [], timeout: true },
      })),
      ...botSubmissions(bots, rows, [...book.values()], rng),
    ]
    const res = autoStep(state, all, { humans }, rng)
    expect(res.rejected, `seed ${seed}`).toBeNull()
    for (const s of res.states) expect(violations(s), `seed ${seed}`).toEqual([])
    state = last(res.states)
    view = autoProjection(res.states, settings, { humans }, rng)
    phase = { startedAt: now, notBefore: now + view.minMs, deadline: null }
    if (view.durationSeconds !== null) phase.deadline = now + view.durationSeconds * 1000
    rows = []
    entered = now
  }
  return state
}

describe('mô phỏng', () => {
  it('2.000 ván có AFK, rời phòng và vắng mặt đều đi tới kết quả', () => {
    const teams = new Set<string>()
    for (let seed = 0; seed < 2_000; seed++) teams.add(simulate(seed).winner!.team)
    expect(teams.size).toBeGreaterThan(3)
  }, 120_000)

  it('engine nhận thẳng mọi ván đã gửi vai', () => {
    const sent = { ...base, status: 'sent' as const, day: 0, phase: 'setup' as const, night: null }
    expect(last(step(sent, [], ['p0']).states)).toMatchObject({ status: 'playing', phase: 'night' })
    expect(() => applyCommand(sent, { type: 'finish' }, { randomInt: zero })).toThrow()
  })
})
