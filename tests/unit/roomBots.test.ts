/* Bot trong phòng: hợp lệ với mọi prompt và chỉ dùng điều vai của nó được biết. */
import { describe, expect, it } from 'vitest'
import { applyCommand, suggestCounts, type GameState } from '@engine'
import {
  aggregateRemoteAction,
  aggregateRemoteVote,
  DEFAULT_REMOTE_SETTINGS,
  remoteProjection,
  type PromptPayload,
} from '@shared/remote.ts'
import { botSubmissions, type BotKnowledge } from '@shared/bots.ts'
import { hostMove, seeded, submitProblem } from '../bots/brain'
import { violations } from '../bots/invariants'
import { startedGame } from './helpers'

const payload = (ids: string[], extra: Partial<PromptPayload> = {}): PromptPayload => ({
  title: '',
  instructions: '',
  min: 0,
  max: 1,
  targets: ids.map((id) => ({ id, name: id })),
  ...extra,
})
const times = Array.from({ length: 60 }, (_, i) => seeded(i))
const know = (memberId: string, kind: string, data: Record<string, unknown>): BotKnowledge => ({
  memberId,
  kind,
  payload: data,
})

describe('bot trong phòng', () => {
  it('chơi trọn ván mọi cỡ phòng, lựa chọn nào server cũng nhận', () => {
    const settings = { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' as const }
    const full = ['wolf', 'whitewolf', 'cupid', 'guard', 'witch', 'seer', 'piper', 'hunter']
    for (let seed = 0; seed < 150; seed++) {
      const rng = seeded(seed)
      const counts = suggestCounts(4 + (seed % 12)).counts
      const roles =
        seed % 3 === 0 ? full : Object.entries(counts).flatMap(([id, n]) => Array(n).fill(id))
      let state: GameState = startedGame(roles, { chief: seed % 2 === 0 })
      const book = new Map<string, BotKnowledge>()
      for (let turn = 0; state.status !== 'ended'; turn++) {
        expect(turn, `seed ${seed}`).toBeLessThan(400)
        const view = remoteProjection(state, settings)
        for (const row of view.knowledge) book.set(`${row.memberId}:${row.kind}:${row.day}`, row)
        if (view.prompts.length) {
          const rows = botSubmissions(view.prompts, [], [...book.values()], rng)
          view.prompts.forEach((prompt, i) => {
            expect(rows[i]!.memberId).toBe(prompt.memberId)
            expect(
              submitProblem(prompt.kind, prompt.payload, rows[i]!.payload),
              `seed ${seed} · ${prompt.kind}`,
            ).toBeNull()
          })
          const commands =
            view.kind === 'day_voting'
              ? [aggregateRemoteVote(state, rows)]
              : aggregateRemoteAction(state, rows)
          state = commands.reduce((s, c) => applyCommand(s, c, { randomInt: rng }), state)
        } else state = applyCommand(state, hostMove(state, rng), { randomInt: rng })
        expect(violations(state), `seed ${seed}`).toEqual([])
      }
    }
  })

  it('Sói bot theo mục tiêu của Sói thật; toàn bot thì chọn chung một người', () => {
    const wolves = ['w1', 'w2', 'w3'].map((memberId) => ({
      memberId,
      kind: 'wolf',
      payload: payload(['a', 'b', 'c'], { min: 1 }),
    }))
    for (const rng of times) {
      const follow = botSubmissions(
        wolves.slice(1),
        [{ memberId: 'w1', payload: { targets: ['b'] } }],
        [],
        rng,
      )
      expect(follow.map((row) => row.payload.targets)).toEqual([['b'], ['b']])
      const alone = botSubmissions(wolves, [], [], rng).map((row) => row.payload.targets![0])
      expect(new Set(alone).size).toBe(1)
    }
  })

  it('khi bỏ phiếu: không bầu mình, đồng đội hay người yêu; Tiên tri bầu Sói đã soi', () => {
    const vote = (memberId: string, knowledge: BotKnowledge[], rng: (n: number) => number) =>
      botSubmissions(
        [{ memberId, kind: 'vote', payload: payload(['me', 'mate', 'love', 'x', 'y']) }],
        [],
        knowledge,
        rng,
      )[0]!.payload.targets![0]
    for (const rng of times) {
      const loyal = [
        know('me', 'wolf_pack', { memberIds: ['mate'] }),
        know('me', 'lover', { partnerId: 'love' }),
      ]
      expect(['x', 'y']).toContain(vote('me', loyal, rng))
      const seer = [
        know('me', 'seer', { targetId: 'x', wolf: true }),
        know('me', 'seer', { targetId: 'y', wolf: false }),
      ]
      expect(vote('me', seer, rng)).toBe('x')
    }
  })

  it('không dùng thông tin riêng của người khác', () => {
    const picks = times.map(
      (rng) =>
        botSubmissions(
          [{ memberId: 'me', kind: 'vote', payload: payload(['me', 'x', 'y']) }],
          [],
          [know('other', 'seer', { targetId: 'x', wolf: true })],
          rng,
        )[0]!.payload.targets![0],
    )
    expect(new Set(picks)).toEqual(new Set(['x', 'y']))
  })

  it('Phù thủy bot luôn tự cứu, không dùng bình đã hết', () => {
    for (const rng of times) {
      const [row] = botSubmissions(
        [
          {
            memberId: 'me',
            kind: 'witch',
            payload: payload([], {
              wolfVictim: { id: 'me', name: 'me' },
              healAvailable: true,
              poisonAvailable: false,
            }),
          },
        ],
        [],
        [],
        rng,
      )
      expect(row!.payload).toEqual({ targets: [], heal: true, poison: null })
    }
  })
})
