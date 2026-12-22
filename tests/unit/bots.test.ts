/* Bot tự chơi hàng nghìn ván trên engine: mọi lệnh đều được soi bằng tests/bots/invariants.ts. */
import { describe, expect, it } from 'vitest'
import {
  applyCommand,
  createGame,
  EngineError,
  ROLES,
  SINGLETON_ROLE_IDS,
  suggestCounts,
  type Command,
  type GameState,
  type RoleDef,
} from '@engine'
import {
  aggregateRemoteAction,
  aggregateRemoteVote,
  DEFAULT_REMOTE_SETTINGS,
  remoteProjection,
} from '../../supabase/functions/_shared/remote'
import {
  answerPrompt,
  chance,
  hostMove,
  pick,
  sample,
  seeded,
  submitProblem,
  type Rng,
} from '../bots/brain'
import { violations } from '../bots/invariants'

const CUSTOM: RoleDef[] = (['village', 'wolf', 'solo'] as const).map((team) => ({
  id: 'custom:' + team,
  name: 'Vai ' + team,
  team,
  icon: 'sparkles',
  short: '',
  skill: '',
  wake: '',
  custom: true,
  gm: true,
  wakes: team !== 'village',
}))

/** Đóng băng trạng thái: engine mà sửa bản cũ (hỏng hoàn tác) thì ném lỗi ngay. */
function freeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x)
    Object.values(x).forEach(freeze)
  }
  return x
}

function randomCounts(rng: Rng, n: number) {
  if (chance(rng, 25)) return suggestCounts(n).counts
  const counts: Record<string, number> = { wolf: 1 }
  const pool = [...ROLES.map((r) => r.id), ...CUSTOM.map((r) => r.id)]
  for (let left = n - 1; left > 0; left--) {
    let id = chance(rng, 25) ? 'villager' : pick(rng, pool)
    if (SINGLETON_ROLE_IDS.has(id) && counts[id]) id = 'villager'
    counts[id] = (counts[id] ?? 0) + 1
  }
  return counts
}

function newGame(rng: Rng, n: number, device: (i: number) => boolean = () => true) {
  const flag = () => chance(rng, 50)
  const options = {
    chief: flag(),
    revealOnDeath: flag(),
    hunterShootsWhenPoisoned: flag(),
    witchSelfHeal: flag(),
    callDeadRoles: flag(),
  }
  const seats = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`,
    name: `Bot ${i + 1}`,
    seat: i + 1,
    device: device(i),
  }))
  let s = createGame('Ván bot', options, randomCounts(rng, n), CUSTOM)
  for (const type of ['deal', 'send', 'start'] as const)
    s = applyCommand(s, { type }, { randomInt: rng, seats })
  return freeze(s)
}

/** Can thiệp tay của quản trò, xen vào bất cứ lúc nào. */
function meddle(s: GameState, rng: Rng): Command | null {
  const alive = s.players.filter((p) => p.alive)
  const dead = s.players.filter((p) => !p.alive)
  if (s.winner) return null
  switch (rng(4)) {
    case 0: {
      const free = alive.filter((p) => !s.night?.actions.gmKills?.includes(p.id))
      return free.length ? { type: 'player.kill', playerId: pick(rng, free).id } : null
    }
    case 1:
      return dead.length ? { type: 'player.revive', playerId: pick(rng, dead).id } : null
    case 2:
      return s.options.chief && alive.length
        ? { type: 'player.setChief', playerId: chance(rng, 80) ? pick(rng, alive).id : null }
        : null
    default:
      return chance(rng, 10) ? { type: 'reset' } : null
  }
}

const winners = new Map<string, number>()
const causes = new Map<string, number>()
const seenRoles = new Set<string>()
const bump = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1)

function play(
  seed: number,
  n: number,
  next: (s: GameState, rng: Rng) => Command[],
  options: { meddling?: number; device?: (i: number) => boolean } = {},
): GameState {
  const rng = seeded(seed)
  let s = newGame(rng, n, options.device)
  let edited = false
  let unsettled = false
  const trail: string[] = []
  const apply = (command: Command) => {
    trail.push(JSON.stringify(command))
    s = freeze(applyCommand(s, command, { randomInt: rng }))
    if (command.type === 'player.revive') edited = true
    if (command.type === 'reset') edited = false
    // Hồi sinh rồi đổi Trưởng làng/sửa phiếu vẫn chưa phải bước đi tới.
    if (command.type === 'player.revive') unsettled = true
    else if (!['player.setChief', 'vote.tally', 'vote.clear', 'vote.revote'].includes(command.type))
      unsettled = false
    const bad = violations(s, edited, unsettled)
    if (bad.length)
      throw new Error(`seed ${seed}, ${n} bot: ${bad.join('; ')}\n${trail.slice(-6).join('\n')}`)
  }
  for (let turn = 0; s.status !== 'ended'; turn++) {
    if (turn > 3000) throw new Error(`seed ${seed}, ${n} bot: ván không bao giờ kết thúc`)
    const extra = options.meddling && chance(rng, options.meddling) ? meddle(s, rng) : null
    if (extra) apply(extra)
    else
      try {
        next(s, rng).forEach(apply)
      } catch (e) {
        if (e instanceof EngineError)
          throw new Error(
            `seed ${seed}, ${n} bot: engine từ chối lệnh hợp lệ (${e.code} ${e.message})\n${trail.slice(-6).join('\n')}`,
            { cause: e },
          )
        throw e
      }
  }
  bump(winners, s.winner!.team)
  s.players.forEach((p) => {
    seenRoles.add(p.roleId)
    if (p.death) bump(causes, p.death.cause)
  })
  return s
}

/** Một lượt từ xa: từng bot trả lời prompt của mình rồi quản trò khóa lượt. */
function remoteMove(s: GameState, rng: Rng): Command[] {
  const phase = remoteProjection(s, DEFAULT_REMOTE_SETTINGS)
  if (!['night_action', 'effect_resolution', 'day_voting'].includes(phase.kind))
    return [hostMove(s, rng)]
  // Không ai có máy riêng trong bước này: quản trò nhập hộ như chơi cùng phòng.
  if (!phase.prompts.length) return [hostMove(s, rng)]
  const submissions = phase.prompts.map((prompt) => {
    if (chance(rng, 5))
      return { memberId: prompt.memberId, payload: { targets: [], timeout: true } }
    const payload = answerPrompt(prompt.kind, prompt.payload, rng)
    const problem = submitProblem(prompt.kind, prompt.payload, payload)
    if (problem) throw new Error(`Bot không gửi được "${prompt.kind}": ${problem}`)
    return { memberId: prompt.memberId, payload }
  })
  const actor = (id: string) => s.players.find((p) => p.id === id)!
  for (const prompt of phase.prompts) {
    if (phase.kind !== 'effect_resolution' && !actor(prompt.memberId).alive)
      throw new Error('Người đã chết vẫn nhận prompt')
    for (const target of prompt.payload.targets)
      if (!actor(target.id).alive) throw new Error('Prompt cho chọn người đã chết')
  }
  return phase.kind === 'day_voting'
    ? [aggregateRemoteVote(s, submissions)]
    : aggregateRemoteAction(s, submissions)
}

/** Tăng để soi kỹ hơn: BOT_GAMES=5000 npx vitest run tests/unit/bots.test.ts */
const GAMES = Number(process.env.BOT_GAMES ?? 300)

describe('bot tự chơi trọn ván', { timeout: 300_000 }, () => {
  it(`5 bot chơi cùng phòng: ${GAMES} ván`, () => {
    for (let seed = 1; seed <= GAMES; seed++) play(seed, 5, (s, rng) => [hostMove(s, rng)])
  })

  it(`4–30 bot chơi cùng phòng: ${GAMES} ván`, () => {
    for (let seed = 1; seed <= GAMES; seed++)
      play(10_000 + seed, 4 + (seed % 27), (s, rng) => [hostMove(s, rng)])
  })

  it(`bot chơi từ xa qua prompt riêng: ${GAMES} ván`, () => {
    for (let seed = 1; seed <= GAMES; seed++) play(20_000 + seed, 4 + (seed % 13), remoteMove)
  })

  it(`phòng từ xa có người không dùng máy: ${GAMES} ván`, () => {
    for (let seed = 1; seed <= GAMES; seed++)
      play(30_000 + seed, 4 + (seed % 13), remoteMove, { device: (i) => i % 3 !== 0 })
  })

  it(`quản trò loại, hồi sinh, đổi Trưởng làng, reset giữa chừng: ${GAMES} ván`, () => {
    for (let seed = 1; seed <= GAMES; seed++)
      play(40_000 + seed, 4 + (seed % 13), (s, rng) => [hostMove(s, rng)], { meddling: 12 })
  })

  it('đã đi qua mọi vai, mọi kiểu thắng và mọi nguyên nhân chết', () => {
    expect([...seenRoles].sort()).toEqual([...ROLES, ...CUSTOM].map((r) => r.id).sort())
    expect([...winners.keys()].sort()).toEqual(
      ['lovers', 'none', 'piper', 'tanner', 'village', 'whitewolf', 'wolf'].sort(),
    )
    expect([...causes.keys()].sort()).toEqual(
      ['gm', 'hunter', 'lover', 'poison', 'vote', 'whitewolf', 'wolf'].sort(),
    )
  })

  it('lệnh rác bất kỳ lúc nào chỉ bị từ chối có kiểm soát, không làm hỏng ván', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const rng = seeded(50_000 + seed)
      let s = newGame(rng, 5)
      for (let turn = 0; turn < 60 && s.status !== 'ended'; turn++) {
        const before = JSON.stringify(s)
        for (let i = 0; i < 5; i++) {
          const command = junk(s, rng)
          try {
            const after = applyCommand(s, command, { randomInt: rng })
            const bad = violations(after, true, true)
            if (bad.length) throw new Error(`${JSON.stringify(command)} → ${bad.join('; ')}`)
          } catch (e) {
            if (!(e instanceof EngineError)) throw e
          }
        }
        expect(JSON.stringify(s)).toBe(before)
        s = freeze(applyCommand(s, hostMove(s, rng), { randomInt: rng }))
      }
    }
  })
})

function junk(s: GameState, rng: Rng): Command {
  const ids = [...s.players.map((p) => p.id), 'không-có']
  const id = () => pick(rng, ids)
  const step = pick(rng, [...(s.night?.steps ?? []), 'wolf', 'linh tinh'])
  const stepIndex = (s.night?.step ?? 0) + (chance(rng, 80) ? 0 : 1)
  const commands: Command[] = [
    {
      type: 'night.act',
      step,
      stepIndex,
      targets: sample(rng, ids, rng(4)),
      heal: chance(rng, 50),
      poison: chance(rng, 50) ? id() : null,
      timeout: chance(rng, 20),
    },
    { type: 'night.sleep', step, stepIndex },
    { type: 'night.end' },
    { type: 'night.start' },
    { type: 'day.goto', step: pick(rng, ['announce', 'discuss', 'vote'] as const) },
    { type: 'vote.tally', votes: { [id()]: rng(8), [id()]: rng(8) }, chiefVote: id() },
    { type: 'vote.revote' },
    { type: 'vote.eliminate', target: id(), reason: chance(rng, 50) ? 'x' : undefined },
    { type: 'vote.skip' },
    { type: 'effect.resolve', effectId: 1 + rng(4), target: id() },
    { type: 'player.kill', playerId: id() },
    { type: 'player.revive', playerId: id() },
    { type: 'player.setChief', playerId: id() },
    { type: 'finish' },
    { type: 'deal' },
    { type: 'send' },
    { type: 'start' },
  ]
  return pick(rng, commands)
}
