import { describe, expect, it } from 'vitest'
import type { GameState } from '@engine'
import {
  aggregateRemoteAction,
  aggregateRemoteVote,
  DEFAULT_REMOTE_SETTINGS,
  parsePlayerCommand,
  remoteProjection,
} from '@shared/remote.ts'
import { act, run, startedGame } from './helpers'

describe('remote contracts', () => {
  it('parses player commands without accepting identity fields or oversized chat', () => {
    expect(parsePlayerCommand({ type: 'player.ready', ready: true })).toEqual({
      type: 'player.ready',
      ready: true,
    })
    expect(
      parsePlayerCommand({ type: 'chat.send', channel: 'public', body: 'x'.repeat(501) }),
    ).toBeNull()
    expect(
      parsePlayerCommand({ type: 'vote.submit', phaseSequence: 2, candidateId: 'bad' }),
    ).toBeNull()
  })

  it('projects only the current actors and valid targets for a night prompt', () => {
    const state = startedGame(['guard', 'wolf', 'villager', 'seer'])
    const projection = remoteProjection(state, { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' })
    expect(projection).toMatchObject({
      kind: 'night_action',
      step: 'guard',
      requiredCount: 1,
    })
    expect(projection.prompts.map((p) => p.memberId)).toEqual(['p0'])
    expect(projection.prompts[0]!.payload.targets).toHaveLength(4)
  })

  it('keeps local rooms on the existing defaults', () => {
    expect(DEFAULT_REMOTE_SETTINGS.mode).toBe('local')
    expect(DEFAULT_REMOTE_SETTINGS.revealIndividualVotes).toBe(false)
    expect(DEFAULT_REMOTE_SETTINGS.revealWolfChatAfterGame).toBe(true)
  })

  it('aggregates wolf consensus and turns a tie into a safe timeout', () => {
    const state = startedGame(['wolf', 'whitewolf', 'villager', 'villager'])
    expect(
      aggregateRemoteAction(state, [
        { memberId: 'p0', payload: { targets: ['p2'] } },
        { memberId: 'p1', payload: { targets: ['p2'] } },
      ]),
    ).toEqual([{ type: 'night.act', step: 'wolf', stepIndex: 0, targets: ['p2'] }])
    expect(
      aggregateRemoteAction(state, [
        { memberId: 'p0', payload: { targets: ['p2'] } },
        { memberId: 'p1', payload: { targets: ['p3'] } },
      ]),
    ).toEqual([{ type: 'night.act', step: 'wolf', stepIndex: 0, targets: [], timeout: true }])
  })

  it('separates the seer action from acknowledging its private result', () => {
    const initial = startedGame(['seer', 'wolf', 'villager', 'villager'])
    const state = run(initial, {
      type: 'night.act',
      step: 'wolf',
      stepIndex: 0,
      targets: ['p2'],
    })
    expect(
      aggregateRemoteAction(state, [{ memberId: 'p0', payload: { targets: ['p1'] } }]),
    ).toEqual([{ type: 'night.act', step: 'seer', stepIndex: 1, targets: ['p1'] }])
    state.night!.actions.seer = 'p1'
    expect(aggregateRemoteAction(state, [{ memberId: 'p0', payload: { targets: [] } }])).toEqual([
      { type: 'night.sleep', step: 'seer', stepIndex: 1 },
    ])
    expect(remoteProjection(state, { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' })).toMatchObject({
      prompts: [{ memberId: 'p0', kind: 'seer_result' }],
    })
  })

  it('projects private seer knowledge, lovers and charmed notices without public data', () => {
    const state = startedGame(['cupid', 'seer', 'piper', 'wolf'])
    state.night!.actions.cupid = ['p0', 'p1']
    state.night!.actions.seer = 'p3'
    state.night!.actions.piper = ['p0', 'p1']
    const projection = remoteProjection(state, { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' })
    expect(projection.knowledge).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ memberId: 'p0', kind: 'lover' }),
        expect.objectContaining({ memberId: 'p1', kind: 'seer' }),
        expect.objectContaining({ memberId: 'p3', kind: 'wolf_pack' }),
      ]),
    )
    expect(projection.notices.map((notice) => [notice.memberId, notice.kind])).toEqual([
      ['p0', 'charmed'],
      ['p1', 'charmed'],
    ])
  })

  it('does not publish pack knowledge before the game starts', () => {
    const state = startedGame(['wolf', 'villager', 'villager', 'villager'])
    state.status = 'dealt'
    expect(
      remoteProjection(state, { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' }).knowledge,
    ).toEqual([])
  })

  it('aggregates private votes and adds the chief weight in the engine', () => {
    const state = startedGame(['wolf', 'villager', 'villager', 'villager'])
    state.phase = 'day'
    state.night = null
    state.dayState = { step: 'vote', voteOnly: null, result: null, resolved: false }
    state.players[0]!.chief = true
    expect(
      aggregateRemoteVote(state, [
        { memberId: 'p0', payload: { targets: ['p2'] } },
        { memberId: 'p1', payload: { targets: ['p2'] } },
        { memberId: 'p2', payload: { targets: [] } },
      ]),
    ).toEqual({ type: 'vote.tally', votes: { p2: 2 }, chiefVote: 'p2' })
    expect(aggregateRemoteVote(state, [])).toEqual({ type: 'vote.skip' })
  })

  it('projects and aggregates a queued hunter effect for the affected player', () => {
    const state = startedGame(['hunter', 'wolf', 'villager', 'villager'])
    state.phase = 'day'
    state.night = null
    state.dayState = { step: 'announce', voteOnly: null, result: null, resolved: false }
    state.effects = [{ id: 7, kind: 'hunter', playerId: 'p0' }]
    state.players[0]!.alive = false
    const projection = remoteProjection(state, { ...DEFAULT_REMOTE_SETTINGS, mode: 'remote' })
    expect(projection).toMatchObject({
      kind: 'effect_resolution',
      requiredCount: 1,
      prompts: [{ memberId: 'p0', kind: 'hunter' }],
    })
    expect(
      aggregateRemoteAction(state, [{ memberId: 'p0', payload: { targets: ['p2'] } }]),
    ).toEqual([{ type: 'effect.resolve', effectId: 7, target: 'p2' }])
  })
})

describe('bug từ xa do bot tìm ra', () => {
  const at = (g: GameState) => remoteProjection(g, DEFAULT_REMOTE_SETTINGS)

  it('bỏ lượt hộ Cupid, Tiên tri, Người thổi sáo không bị engine từ chối', () => {
    let g = startedGame(['cupid', 'wolf', 'seer', 'piper', 'villager'])
    for (const step of ['cupid', 'wolf', 'seer', 'piper']) {
      expect(at(g).step).toBe(step)
      const memberId = at(g).prompts[0]!.memberId
      g = run(
        g,
        ...aggregateRemoteAction(g, [{ memberId, payload: { targets: [], timeout: true } }]),
      )
    }
    expect(at(g).kind).toBe('night_review')
  })

  it('Phù thủy nhận được danh sách người để đầu độc', () => {
    const g = act(startedGame(['witch', 'wolf', 'villager', 'villager', 'villager']), 'wolf', {
      targets: ['p2'],
    })
    expect(at(g).prompts[0]!.payload.targets).toHaveLength(5)
    const used = { ...g, witch: { heal: true, poison: false } }
    expect(at(used).prompts[0]!.payload).toMatchObject({ targets: [], poisonAvailable: false })
  })

  it('Người thổi sáo chỉ còn một mục tiêu thì chỉ cần chọn một', () => {
    let g = startedGame(['piper', 'wolf', 'villager', 'villager'])
    g = act(g, 'wolf', { targets: ['p3'] })
    g = structuredClone(g)
    g.players.forEach((p) => (p.charmed = p.id === 'p2' || p.id === 'p3'))
    expect(at(g).prompts[0]!.payload).toMatchObject({ min: 1, max: 2 })
  })
})
