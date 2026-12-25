/* Quản trò thêm bot vào phòng từ xa: quyền, giới hạn, bí mật và trọn một ván. */
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { GameState } from '@engine'
import { seeded } from '../bots/brain'
import { violations } from '../bots/invariants'
import { joinBot, openPrompt, ready } from '../bots/remotePlayer'
import { RemoteTable } from '../bots/remoteTable'
import { command, hostClient, localClient, playerCommand, rpc, serviceClient } from './env'

interface Member {
  id: string
  name: string
  bot: boolean
}

const open = async (mode = 'remote') => {
  const { db } = await hostClient()
  const { data } = await rpc<{ id: string; code: string }>(db, 'create_room', {
    p_name: 'Phòng có bot',
    p_options: { mode },
  })
  return { db, ...data }
}
const addBot = (db: SupabaseClient, room: string) =>
  rpc<Member>(db, 'host_add_bot', { p_room: room })

describe('thêm bot', () => {
  it('chỉ quản trò, chỉ phòng từ xa đang mở, tối đa bằng sức chứa của phòng', async () => {
    const room = await open()
    const person = await joinBot(room.code, 'An')
    expect((await addBot(person.db, room.id)).error).not.toBeNull()
    expect((await addBot((await open('local')).db, room.id)).error).not.toBeNull()
    const local = await open('local')
    expect((await addBot(local.db, local.id)).error?.code).toBe('LOCAL_ROOM')

    const names = new Set<string>()
    for (let i = 0; i < 29; i++) {
      const { data, error } = await addBot(room.db, room.id)
      expect(error).toBeNull()
      names.add(data.name)
    }
    expect(names.size).toBe(29)
    expect((await addBot(room.db, room.id)).error?.code).toBe('ROOM_FULL')

    await ready(person)
    expect((await rpc(room.db, 'host_lock', { p_room: room.id })).error).toBeNull()
    expect((await addBot(room.db, room.id)).error?.code).toBe('ROOM_LOCKED')
  })

  it('mời bot ra được, số lượt vào phòng không tính bot', async () => {
    const room = await open()
    const joined = async () =>
      (await serviceClient().rpc('admin_overview', { p_days: 1 })).data.totals.membersJoined
    const before = await joined()
    const { data: bot } = await addBot(room.db, room.id)
    expect(await joined()).toBe(before)
    await joinBot(room.code, 'An')
    expect(await joined()).toBe(before + 1)
    expect((await rpc(room.db, 'host_kick', { p_member: bot.id })).error).toBeNull()
    const { data } = await room.db
      .from('room_members')
      .select('id')
      .eq('room_id', room.id)
      .eq('status', 'active')
    expect(data).toHaveLength(1)
  })
})

const isPerson = (table: RemoteTable, id: string) => table.bots.some((p) => p.memberId === id)
const who = (state: GameState, role: string) => state.players.filter((p) => p.roleId === role)

describe('ván có bot', { timeout: 120_000 }, () => {
  it('người thật chưa sẵn sàng thì có bot vẫn chưa chốt được', async () => {
    const room = await open()
    const person = await joinBot(room.code, 'An')
    for (let i = 0; i < 3; i++) await addBot(room.db, room.id)
    expect((await rpc(room.db, 'host_lock', { p_room: room.id })).error?.code).toBe('NOT_READY')
    await ready(person)
    expect((await rpc(room.db, 'host_lock', { p_room: room.id })).error).toBeNull()
  })

  it.each([
    ['2 người 3 bot', ['An', 'Bình'], 3, { wolf: 1, seer: 1, witch: 1, hunter: 1, guard: 1 }],
    ['1 người 4 bot', ['An'], 4, { wolf: 2, cupid: 1, piper: 1, villager: 1 }],
    ['5 bot không có ai', [], 5, { wolf: 1, whitewolf: 1, cupid: 1, witch: 1, tanner: 1 }],
    [
      '3 người 9 bot',
      ['An', 'Bình', 'Chi'],
      9,
      {
        wolf: 3,
        seer: 1,
        witch: 1,
        hunter: 1,
        guard: 1,
        cupid: 1,
        piper: 1,
        idiot: 1,
        villager: 2,
      },
    ],
  ] as [string, string[], number, Record<string, number>][])(
    '%s: chơi trọn ván rồi chơi lại, không ai đọc được lựa chọn của bot',
    async (_, names, bots, counts) => {
      const table = await RemoteTable.open(names, { chief: true }, bots)
      for (const round of [1, 2, 3]) {
        const rng = seeded(round * 31 + bots)
        await table.start(counts)
        for (let turn = 0; ; turn++) {
          const state = await table.state()
          expect(state.players).toHaveLength(names.length + bots)
          expect(violations(state)).toEqual([])
          if (state.status === 'ended') break
          expect(turn).toBeLessThan(200)
          await table.step(rng, round === 3 ? 25 : 0)
        }
        for (const [db, own] of [
          [table.host, undefined],
          ...table.bots.map((p) => [p.db, p.memberId] as const),
        ] as const)
          for (const name of ['game_action_submissions', 'game_prompts', 'private_knowledge']) {
            if (db === table.host && name !== 'game_action_submissions') continue
            const { data } = await db.from(name).select('member_id')
            expect(data!.filter((row) => row.member_id !== own)).toEqual([])
          }
      }
    },
  )

  it('Sói bot cắn đúng người Sói thật chọn; còn Sói thật chưa chọn thì không khóa được', async () => {
    const table = await RemoteTable.open(['An', 'Bình'], {}, 5)
    for (let round = 0; round < 4; round++) {
      await table.start({ wolf: 3, villager: 4 }, (state) => {
        const people = who(state, 'wolf').filter((p) => isPerson(table, p.id))
        return people.length === 1
      })
      const state = await table.state()
      const wolf = table.bots.find((p) => who(state, 'wolf').some((w) => w.id === p.memberId))!
      const prompt = (await openPrompt(wolf, table.gameId))!
      expect((await table.send({ type: 'remote.lock' })).error?.code).toBe('WAITING_ACTORS')
      const target = prompt.payload.targets[round % prompt.payload.targets.length]!.id
      const sent = await playerCommand(wolf.db, {
        roomId: table.roomId,
        gameId: table.gameId,
        command: {
          type: 'action.submit',
          promptId: prompt.id,
          phaseSequence: prompt.phase_sequence,
          payload: { targets: [target] },
        },
      })
      expect(sent.error).toBeUndefined()
      await table.must({ type: 'remote.lock' })
      expect((await table.state()).night!.actions.wolf).toBe(target)
      await table.must({ type: 'night.end' })
      const rng = seeded(round)
      while ((await table.state()).status !== 'ended') await table.step(rng)
    }
  })

  it('Tiên tri bot soi xong thì kết quả đúng và chỉ vào Sổ riêng của nó', async () => {
    const table = await RemoteTable.open([], {}, 6)
    for (let round = 0; round < 6; round++) {
      await table.start({ wolf: 1, seer: 1, villager: 4 })
      const rng = seeded(round)
      while ((await table.state()).phase === 'night') await table.step(rng)
      const { data } = await table.host
        .from('private_knowledge')
        .select('member_id,payload')
        .eq('game_id', table.gameId)
        .eq('kind', 'seer')
      const state = await table.state()
      const seer = who(state, 'seer')[0]!
      expect(data!.map((row) => row.member_id)).toEqual([seer.id])
      const seen = data![0]!.payload as { targetId: string; wolf: boolean }
      expect(seen.wolf).toBe(who(state, 'wolf')[0]!.id === seen.targetId)
      while ((await table.state()).status !== 'ended') await table.step(rng)
    }
  })

  it('hoàn tác lượt của bot rồi khóa lại được; khóa hai lần chỉ tính một', async () => {
    const table = await RemoteTable.open([], {}, 5)
    await table.start({ wolf: 1, seer: 1, villager: 3 })
    const before = await table.state()
    const id = randomUUID()
    const first = await table.send({ type: 'remote.lock' }, id)
    expect(first.error).toBeUndefined()
    const bitten = (await table.state()).night!.actions.wolf
    // Mất mạng rồi gửi lại: không chọn lại mục tiêu khác.
    expect((await table.send({ type: 'remote.lock' }, id)).data).toMatchObject({ duplicate: true })
    expect((await table.state()).night!.actions.wolf).toBe(bitten)

    await table.must({ type: 'undo' })
    expect((await table.state()).night!.step).toBe(before.night!.step)
    await table.must({ type: 'remote.lock' })
    // Tiên tri bot soi xong rồi hoàn tác: kết quả soi cũ không còn trong Sổ riêng.
    await table.must({ type: 'remote.lock' })
    await table.must({ type: 'undo' })
    const notes = await table.host
      .from('private_knowledge')
      .select('id')
      .eq('game_id', table.gameId)
      .eq('kind', 'seer')
    expect(notes.data).toEqual([])

    // Hai tab cùng khóa một lúc: đúng một lệnh thắng.
    const revision = table.revision
    const both = await Promise.all(
      [1, 2].map(() =>
        command(table.host, {
          scope: 'game',
          gameId: table.gameId,
          expectedRevision: revision,
          command: { type: 'remote.lock' },
        }),
      ),
    )
    expect(both.map((res) => res.status).sort()).toEqual([200, 409])
  })

  it('người chơi không điều khiển, giả làm hay đọc trộm bot được', async () => {
    const table = await RemoteTable.open(['An'], {}, 4)
    const [person] = table.bots
    await table.start(
      { wolf: 1, seer: 1, villager: 3 },
      (state) => !isPerson(table, who(state, 'wolf')[0]!.id),
    )
    const { data: prompts } = await table.host
      .from('game_prompts')
      .select('id,member_id,phase_sequence')
      .eq('game_id', table.gameId)
    const [prompt] = prompts!
    const forged = await playerCommand(person!.db, {
      roomId: table.roomId,
      gameId: table.gameId,
      command: {
        type: 'action.submit',
        promptId: prompt!.id,
        phaseSequence: prompt!.phase_sequence,
        payload: { targets: [person!.memberId] },
      },
    })
    expect(forged.error?.code).toBe('NO_PROMPT')
    for (const patch of [{ bot: true }, { user_id: person!.memberId }]) {
      await person!.db.from('room_members').update(patch).eq('room_id', table.roomId)
      await table.host.from('room_members').update(patch).eq('room_id', table.roomId)
    }
    const { data: members } = await table.host
      .from('room_members')
      .select('bot,user_id')
      .eq('room_id', table.roomId)
    expect(members!.filter((m) => m.bot)).toHaveLength(4)
    expect(members!.filter((m) => m.user_id)).toHaveLength(1)
    expect((await localClient().rpc('host_add_bot', { p_room: table.roomId })).error).not.toBeNull()
  })

  it('hai tab cùng thêm bot, tên trùng với người thật, mở lại phòng rồi thêm tiếp', async () => {
    const room = await open()
    await ready(await joinBot(room.code, 'Bot Mít'))
    const added = await Promise.all(Array.from({ length: 12 }, () => addBot(room.db, room.id)))
    expect(added.map((res) => res.error)).toEqual(Array(12).fill(null))
    const { data } = await room.db.from('room_members').select('name,seat').eq('room_id', room.id)
    expect(new Set(data!.map((m) => m.name.toLowerCase())).size).toBe(13)
    expect(new Set(data!.map((m) => m.seat)).size).toBe(13)
    await rpc(room.db, 'host_lock', { p_room: room.id })
    await rpc(room.db, 'host_unlock', { p_room: room.id })
    expect((await addBot(room.db, room.id)).error).toBeNull()
    expect((await rpc(room.db, 'host_lock', { p_room: room.id })).error).toBeNull()
    expect((await rpc(room.db, 'host_close', { p_room: room.id })).error).toBeNull()
  })
})
