/* 5 bot + quản trò chơi trọn ván qua Edge Function, Postgres và RLS thật. */
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { GameState, PublicState } from '@engine'
import { currentStep } from '@engine'
import { seeded } from '../bots/brain'
import { violations } from '../bots/invariants'
import { answer, openPrompt } from '../bots/remotePlayer'
import { RemoteTable } from '../bots/remoteTable'

const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Em']
const DECKS: [string, Record<string, number>][] = [
  ['cổ điển', { wolf: 1, seer: 1, witch: 1, hunter: 1, villager: 1 }],
  ['Cặp đôi và Người thổi sáo', { wolf: 1, cupid: 1, piper: 1, idiot: 1, guard: 1 }],
  ['Sói trắng và Kẻ chán đời', { wolf: 1, whitewolf: 1, tanner: 1, guard: 1, witch: 1 }],
]

/** Mỗi người chỉ đọc được phần của mình; dữ liệu chung không lộ vai. */
async function expectSecrecy(table: RemoteTable, state: GameState) {
  await Promise.all(
    table.bots.map(async (bot) => {
      const own = async (name: string) => {
        const { data, error } = await bot.db.from(name).select('*').eq('game_id', table.gameId)
        expect(error).toBeNull()
        for (const row of data!)
          expect(row.member_id, `${name} lộ cho ${bot.name}`).toBe(bot.memberId)
      }
      await Promise.all(
        ['assignments', 'game_prompts', 'private_knowledge', 'private_notices'].map(own),
      )
      const secrets = await bot.db.from('game_secrets').select('*').eq('game_id', table.gameId)
      expect(secrets.data ?? []).toEqual([])
      const seen = (
        await bot.db.from('games').select('public_state').eq('id', table.gameId).single()
      ).data!.public_state as PublicState
      for (const p of seen.players)
        if (p.role)
          expect(
            state.status === 'ended' || state.players.find((x) => x.id === p.id)!.revealed,
          ).toBe(true)
    }),
  )
}

describe('5 bot chơi trọn ván từ xa', { timeout: 120_000 }, () => {
  it.each(DECKS.map(([name, counts], i) => [name, counts, i] as const))(
    'bộ vai %s: từ chia vai tới kết quả rồi chơi lại',
    async (_, counts, index) => {
      const table = await RemoteTable.open(NAMES, { revealOnDeath: index === 1 })
      for (const round of [1, 2]) {
        const rng = seeded(100 * (index + 1) + round)
        await table.start(counts)
        const trail: string[] = []
        for (let turn = 0; ; turn++) {
          const state = await table.state()
          expect(violations(state), trail.join(' → ')).toEqual([])
          if (turn % 4 === 0 || state.status === 'ended') await expectSecrecy(table, state)
          if (state.status === 'ended') break
          expect(turn, trail.join(' → ')).toBeLessThan(150)
          trail.push(await table.step(rng, round === 2 ? 25 : 0))
        }
        // Mọi máy đều thấy cùng một kết quả.
        for (const bot of table.bots) {
          const { data } = await bot.db
            .from('games')
            .select('status,public_state')
            .eq('id', table.gameId)
            .single()
          expect(data!.status).toBe('ended')
          expect((data!.public_state as PublicState).result!.title).toBeTruthy()
        }
      }
    },
  )

  it('ai mất mạng thì quản trò cũng bỏ lượt hộ được, ván không kẹt', async () => {
    const table = await RemoteTable.open([...NAMES, 'Phúc', 'Giang', 'Hà'])
    await table.start({
      wolf: 1,
      whitewolf: 1,
      cupid: 1,
      guard: 1,
      witch: 1,
      seer: 1,
      piper: 1,
      villager: 1,
    })
    const rng = seeded(7)
    const skipped: string[] = []
    for (;;) {
      const state = await table.state()
      if (state.phase !== 'night') break
      if (currentStep(state)) skipped.push(currentStep(state)!)
      await table.step(rng, 100)
    }
    expect(skipped).toEqual(['cupid', 'guard', 'wolf', 'witch', 'seer', 'piper'])
  })

  it('hoàn tác và reset xóa thông tin riêng không còn đúng', async () => {
    const table = await RemoteTable.open(NAMES)
    await table.start({ cupid: 1, wolf: 1, piper: 1, villager: 2 })
    const act = async (targets: string[]) => {
      const state = await table.state()
      const step = currentStep(state)!
      await table.must({ type: 'night.act', step, stepIndex: state.night!.step, targets })
    }
    const readers = async (name: string, kind: string) =>
      (await table.host.from(name).select('member_id').eq('game_id', table.gameId).eq('kind', kind))
        .data!.map((row) => row.member_id as string)
        .sort()
    const ids = table.bots.map((bot) => bot.memberId)

    await act([ids[0]!, ids[1]!])
    expect(await readers('private_knowledge', 'lover')).toEqual([ids[0]!, ids[1]!].sort())
    await table.must({ type: 'undo' })
    expect(await readers('private_knowledge', 'lover')).toEqual([])
    await act([ids[2]!, ids[3]!])
    expect(await readers('private_knowledge', 'lover')).toEqual([ids[2]!, ids[3]!].sort())

    const state = await table.state()
    const wolf = state.players.find((p) => p.roleId === 'wolf')!
    const piper = state.players.find((p) => p.roleId === 'piper')!
    const others = state.players.filter((p) => p !== wolf && p !== piper).map((p) => p.id)
    await act([others[0]!])
    await act([others[1]!, others[2]!])
    expect(await readers('private_notices', 'charmed')).toEqual([others[1]!, others[2]!].sort())
    // Hoàn tác về ban đêm vẫn giữ thông tin còn đúng của đêm đó.
    await table.must({ type: 'night.end' })
    await table.must({ type: 'undo' })
    expect(await readers('private_knowledge', 'lover')).toEqual([ids[2]!, ids[3]!].sort())
    expect(await readers('private_notices', 'charmed')).toEqual([others[1]!, others[2]!].sort())

    await table.must({ type: 'reset' })
    expect(await readers('private_knowledge', 'lover')).toEqual([])
    expect(await readers('private_notices', 'charmed')).toEqual([])
  })

  it('gửi lại lệnh vì rớt mạng không báo lỗi giả', async () => {
    const table = await RemoteTable.open(NAMES)
    await table.start({ wolf: 1, villager: 4 })
    const wolf = (await table.state()).players.find((p) => p.roleId === 'wolf')!
    const bot = table.bots.find((b) => b.memberId === wolf.id)!
    await answer(bot, table.gameId, (await openPrompt(bot, table.gameId))!, seeded(1))
    const id = randomUUID()
    const first = await table.send({ type: 'remote.lock' }, id)
    expect(first.status).toBe(200)
    const again = await table.send({ type: 'remote.lock' }, id)
    expect(again.error).toBeUndefined()
    expect(again.data).toMatchObject({ duplicate: true, revision: first.data!.revision })
  })
})
