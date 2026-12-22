import { describe, expect, it } from 'vitest'
import { applyCommand, publicView, type Command, type GameState } from '@engine'
import { momentOf } from '@/app/moments'
import { act, rng, run, startedGame } from './helpers'

const between = (a: GameState, b: GameState) => momentOf(publicView(a), publicView(b))

describe('momentOf', () => {
  const night1 = startedGame(['wolf', 'seer', 'villager', 'villager', 'villager'])
  const bitten = act(night1, 'wolf', { targets: ['p2'] })
  const seen = act(bitten, 'seer', { targets: ['p0'] })
  const dawn = run(seen, { type: 'night.end' })

  it('hành động bí mật ban đêm không tạo hiệu ứng nào', () => {
    expect(between(night1, bitten)).toBeNull()
    expect(between(bitten, seen)).toBeNull()
  })

  it('trời sáng báo đúng người chết; hoàn tác thì im lặng', () => {
    expect(between(seen, dawn)).toEqual({ kind: 'dawn', day: 1, deaths: ['p2'] })
    expect(between(dawn, seen)).toBeNull()
    expect(between(dawn, dawn)).toBeNull()
  })

  it('đếm phiếu, loại người, sang đêm và kết quả', () => {
    const step = (s: GameState, command: Command) => applyCommand(s, command, { randomInt: rng })
    const vote = run(
      dawn,
      { type: 'day.goto', step: 'discuss' },
      { type: 'day.goto', step: 'vote' },
    )
    const tally = step(vote, { type: 'vote.tally', votes: { p3: 2 }, chiefVote: null })
    expect(between(vote, tally)).toEqual({ kind: 'votes' })
    const out = step(tally, { type: 'vote.eliminate', target: 'p3' })
    expect(between(tally, out)).toEqual({ kind: 'death', deaths: ['p3'] })
    expect(between(out, step(out, { type: 'night.start' }))).toEqual({ kind: 'night', day: 2 })
    const ended = step(out, { type: 'finish', team: 'wolf' })
    expect(between(out, ended)).toEqual({ kind: 'result', winners: ['p0'] })
  })
})
