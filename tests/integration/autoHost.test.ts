/* Quản trò tự động: bí mật với chủ phòng, điều phối nhiều máy, luyện tập và phòng nhóm. */
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeAll, describe, expect, it } from 'vitest'
import type {
  AdvanceResponse,
  AutoStartResponse,
} from '../../supabase/functions/_shared/commands.ts'
import type { GameState } from '../../supabase/functions/_shared/engine/index.ts'
import { seeded } from '../bots/brain.ts'
import { answer, joinBot, openPrompt, ready, type RemoteBot } from '../bots/remotePlayer.ts'
import { anonClient, command, hostClient, playerCommand, rpc, serviceClient } from './env.ts'

const svc = serviceClient()

async function call<T>(db: SupabaseClient, body: Record<string, unknown>) {
  const res = await command(db, body as never)
  return { ...res, data: res.data as unknown as T | undefined }
}

const advance = async (db: SupabaseClient, gameId: string, sequence?: number) =>
  call<AdvanceResponse>(db, {
    scope: 'advance',
    gameId,
    sequence: sequence ?? (await phaseOf(gameId)).sequence,
  })

const phaseOf = async (gameId: string) =>
  (await svc.from('remote_phases').select('*').eq('game_id', gameId).single()).data as {
    sequence: number
    kind: string
    deadline: string | null
    required_count: number
    submitted_count: number
  }
const stateOf = async (gameId: string) =>
  (await svc.from('game_secrets').select('state').eq('game_id', gameId).single()).data!
    .state as GameState

/** Tua thời gian: coi như mức sàn (và hạn, nếu `expire`) đã qua. */
async function skipTime(gameId: string, expireSeconds?: number) {
  const past = (s: number) => new Date(Date.now() - s * 1000).toISOString()
  await svc
    .from('remote_phase_secrets')
    .update({
      not_before: past(1),
      ...(expireSeconds ? { deadline: past(expireSeconds) } : {}),
    })
    .eq('game_id', gameId)
}

async function practice(players = 6, db?: SupabaseClient) {
  const user = db ? { db, uid: (await db.auth.getUser()).data.user!.id } : await anonClient()
  const res = await call<AutoStartResponse>(user.db, { scope: 'practice', name: 'Lan', players })
  if (!res.data) throw new Error(res.error!.message)
  const { data: me } = await user.db
    .from('room_members')
    .select('id')
    .eq('room_id', res.data.roomId)
    .eq('user_id', user.uid)
    .single()
  const bot: RemoteBot = { ...user, name: 'Lan', memberId: me!.id, roomId: res.data.roomId }
  return { ...user, ...res.data, bot }
}

/** Chủ phòng + `guests` người thật + bot cho đủ `players`. */
async function group(guests = 2, players = 6) {
  const owner = await hostClient()
  const room = await rpc<{ id: string; code: string }>(owner.db, 'create_auto_room', {
    p_name: 'Bàn tự động',
    p_player_name: 'Chủ',
  })
  if (room.error) throw new Error(room.error.message)
  const { data: me } = await owner.db
    .from('room_members')
    .select('id')
    .eq('room_id', room.data.id)
    .eq('user_id', owner.uid)
    .single()
  const people: RemoteBot[] = [
    { db: owner.db, name: 'Chủ', memberId: me!.id, roomId: room.data.id },
  ]
  for (let i = 0; i < guests; i++) {
    const guest = await joinBot(room.data.code, `Khách ${i + 1}`)
    await ready(guest)
    people.push(guest)
  }
  await rpc(owner.db, 'owner_fill_bots', { p_room: room.data.id, p_players: players })
  return { owner, roomId: room.data.id, code: room.data.code, people }
}

async function startGroup(table: Awaited<ReturnType<typeof group>>, counts?: object) {
  const res = await call<AutoStartResponse>(table.owner.db, {
    scope: 'owner',
    roomId: table.roomId,
    command: { type: 'auto.start', ...(counts ? { counts } : {}) },
  })
  if (!res.data) throw new Error(`${res.error!.code} ${res.error!.message}`)
  return res.data.gameId
}

const ack = (p: RemoteBot, gameId: string) =>
  playerCommand(p.db, { roomId: p.roomId, gameId, command: { type: 'player.ackRole' } })

/** Mọi người trả lời prompt đang mở rồi chuyển đúng một phase. */
async function play(people: RemoteBot[], gameId: string, rng = seeded(1)) {
  const state = await stateOf(gameId)
  if (state.status === 'sent') for (const p of people) await ack(p, gameId)
  for (const p of people) {
    const prompt = await openPrompt(p, gameId)
    if (prompt) await answer(p, gameId, prompt, rng)
  }
  await skipTime(gameId, 2)
  const res = await advance(people[0]!.db, gameId)
  expect(res.error).toBeUndefined()
  expect(res.data!.result).toBe('advanced')
  return stateOf(gameId)
}

beforeAll(async () => {
  await svc.from('app_status').update({ auto_host_enabled: true }).eq('id', true)
})

describe('bí mật', () => {
  it('chủ phòng chỉ đọc được dữ liệu của chính mình', async () => {
    const table = await group(2, 8)
    const gameId = await startGroup(table)
    const owner = table.people[0]!
    for (let i = 0; i < 4; i++) await play(table.people, gameId, seeded(i))

    const read = async (name: string) => (await owner.db.from(name).select('*')).data ?? []
    expect(await read('game_secrets')).toEqual([])
    expect(await read('moderation_events')).toEqual([])
    for (const name of ['remote_phase_secrets', 'auto_afk', 'auto_games', 'game_history'])
      expect((await owner.db.from(name).select('*')).data ?? [], name).toEqual([])
    for (const name of [
      'assignments',
      'game_prompts',
      'game_action_submissions',
      'private_knowledge',
      'private_notices',
      'chat_channel_memberships',
    ])
      for (const row of await read(name)) expect(row.member_id, name).toBe(owner.memberId)
    expect((await read('assignments')).length).toBe(1)
    const { data: game } = await owner.db.from('games').select('public_state').single()
    const known = (game!.public_state as { players: { role: unknown; alive: boolean }[] }).players
    expect(known.filter((p) => p.alive && p.role)).toEqual([])
  })

  it('chủ phòng không có quyền quản trò, và không lấy được bằng khôi phục', async () => {
    const table = await group(0, 6)
    const { db } = table.owner
    const gameId = await startGroup(table)
    for (const type of ['remote.lock', 'undo', 'reset', 'finish']) {
      const res = await command(db, {
        scope: 'game',
        gameId,
        expectedRevision: 1,
        command: { type } as never,
      })
      expect(res.error?.code, type).toBe('NOT_HOST')
    }
    const room = { p_room: table.roomId }
    expect((await rpc(db, 'host_close', room)).error?.code).toBe('NOT_HOST')
    expect((await rpc(db, 'rotate_host_recovery', room)).error).not.toBeNull()
    expect((await rpc(db, 'is_game_host', { p_game: gameId })).data).not.toBe(true)
    // Ràng buộc DB: không thể vừa có quản trò vừa có chủ phòng.
    const both = await svc.from('rooms').update({ host_id: table.owner.uid }).eq('id', table.roomId)
    expect(both.error?.message).toContain('rooms_one_authority')
  })

  it('người ngoài phòng bị từ chối ở mọi cửa (bẫy so sánh với NULL)', async () => {
    const table = await group(0, 6)
    const { db } = await hostClient()
    const room = { p_room: table.roomId }
    const { data: member } = await svc
      .from('room_members')
      .select('id')
      .eq('room_id', table.roomId)
      .eq('bot', true)
      .limit(1)
      .single()
    const denied: [string, Record<string, unknown>, string][] = [
      ['host_add_bot', room, 'NOT_HOST'],
      ['host_add_member', { ...room, p_name: 'Lạ' }, 'NOT_HOST'],
      ['host_kick', { p_member: member!.id }, 'NOT_HOST'],
      ['host_lock', room, 'NOT_HOST'],
      ['host_unlock', room, 'NOT_HOST'],
      ['host_close', room, 'NOT_HOST'],
      ['host_mute_member', { p_member: member!.id, p_until: null, p_reason: '' }, 'NOT_HOST'],
      ['owner_fill_bots', { ...room, p_players: 9 }, 'NOT_OWNER'],
      ['owner_kick', { p_member: member!.id }, 'NOT_OWNER'],
      ['owner_close', room, 'NOT_OWNER'],
      ['heartbeat_room', room, 'NOT_IN_ROOM'],
      [
        'send_chat_message',
        {
          ...room,
          p_game: null,
          p_channel: 'lobby',
          p_client_message_id: randomUUID(),
          p_body: 'hi',
        },
        'NOT_MEMBER',
      ],
      [
        'join_voice',
        { ...room, p_game: null, p_channel: 'lobby', p_session: randomUUID() },
        'VOICE_CLOSED',
      ],
    ]
    for (const [fn, args, code] of denied)
      expect((await rpc(db, fn, args)).error?.code, fn).toBe(code)
    const found = await rpc<{ is_host: boolean }[]>(db, 'find_room', { p_code: table.code })
    expect(found.data[0]!.is_host).toBe(false)
    const start = { scope: 'owner', roomId: table.roomId, command: { type: 'auto.start' } }
    expect(await call(db, start)).toMatchObject({ status: 403, error: { code: 'NOT_OWNER' } })
    const gameId = await startGroup(table)
    expect(await advance(db, gameId)).toMatchObject({ status: 403, error: { code: 'NOT_MEMBER' } })
    for (const fn of [
      'create_practice_room',
      'auto_lock_room',
      'auto_reopen_phase',
      'auto_note_afk',
    ])
      expect((await db.rpc(fn, {})).error, fn).not.toBeNull()
  })

  it('bước đêm không để lộ số người, hạn giờ hay lúc có người gửi', async () => {
    const table = await group(3, 4)
    const gameId = await startGroup(table, { wolf: 2, villager: 2 })
    for (const p of table.people) await ack(p, gameId)
    await skipTime(gameId)
    await advance(table.owner.db, gameId)
    const before = await phaseOf(gameId)
    expect(before).toMatchObject({
      kind: 'night_action',
      deadline: null,
      required_count: 0,
      submitted_count: 0,
    })
    const state = await stateOf(gameId)
    const wolf = table.people.find(
      (p) => state.players.find((x) => x.id === p.memberId)!.roleId === 'wolf',
    )!
    const prompt = (await openPrompt(wolf, gameId))!
    const own = await wolf.db.from('game_prompts').select('deadline').eq('id', prompt.id).single()
    expect(own.data!.deadline).not.toBeNull()
    await answer(wolf, gameId, prompt, seeded(1))
    expect(await phaseOf(gameId)).toEqual(before)
    // Hẹn gọi lại giống nhau dù còn mức sàn hay đang chờ người.
    const early = await advance(table.owner.db, gameId)
    await skipTime(gameId)
    const late = await advance(table.owner.db, gameId)
    expect(early.data).toMatchObject({ result: 'wait', retryMs: 1500 })
    expect(late.data).toMatchObject({ result: 'wait', retryMs: 1500 })
  })
})

describe('điều phối', () => {
  it('nhiều máy cùng gọi chỉ chuyển đúng một phase; gọi sớm không có tác dụng', async () => {
    const table = await group(3, 6)
    const gameId = await startGroup(table)
    const { sequence } = await phaseOf(gameId)
    expect((await advance(table.owner.db, gameId)).data!.result).toBe('wait')
    for (const p of table.people) await ack(p, gameId)
    const all = await Promise.all(
      [...table.people, ...table.people].map((p) => advance(p.db, gameId, sequence)),
    )
    expect(all.map((r) => r.status)).toEqual(Array(8).fill(200))
    expect((await phaseOf(gameId)).sequence).toBe(sequence + 1)
    expect((await stateOf(gameId)).night!.step).toBe(0)
    expect((await advance(table.owner.db, gameId, sequence)).data).toMatchObject({
      result: 'stale',
      sequence: sequence + 1,
    })
  })

  it('hết giờ thì bỏ lượt và nhớ người AFK; cả phòng vắng thì mở lại', async () => {
    const table = await group(3, 4)
    const gameId = await startGroup(table, { wolf: 1, villager: 3 })
    for (const p of table.people) await ack(p, gameId)
    await skipTime(gameId)
    await advance(table.owner.db, gameId)
    const { sequence } = await phaseOf(gameId)

    await skipTime(gameId, 60)
    expect((await advance(table.owner.db, gameId)).data!.result).toBe('wait')
    expect((await phaseOf(gameId)).sequence).toBe(sequence)
    const { data: reopened } = await svc
      .from('remote_phase_secrets')
      .select('deadline')
      .eq('game_id', gameId)
      .single()
    expect(new Date(reopened!.deadline as string).getTime()).toBeGreaterThan(Date.now() + 10_000)

    await skipTime(gameId, 2)
    expect((await advance(table.owner.db, gameId)).data!.result).toBe('advanced')
    const state = await stateOf(gameId)
    expect(state.phase).toBe('day')
    const wolf = state.players.find((p) => p.roleId === 'wolf')!.id
    const { data: afk } = await svc.from('auto_afk').select('streak').eq('member_id', wolf).single()
    expect(afk!.streak).toBe(1)
    const { data: row } = await svc.from('room_members').select('afk_count').eq('id', wolf).single()
    expect(row!.afk_count).toBe(0)
  })

  it('người rời giữa ván được bot chơi thay, chủ phòng rời thì chuyển quyền', async () => {
    const table = await group(1, 6)
    const gameId = await startGroup(table)
    const [owner, guest] = table.people as [RemoteBot, RemoteBot]
    await play(table.people, gameId)
    await rpc(owner.db, 'leave_room', { p_room: table.roomId })
    const { data: room } = await svc.from('rooms').select('*').eq('id', table.roomId).single()
    const { data: heir } = await guest.db.auth.getUser()
    expect(room).toMatchObject({ owner_id: heir.user!.id, status: 'locked' })
    let state = await stateOf(gameId)
    for (let i = 0; state.status !== 'ended'; i++) {
      expect(i).toBeLessThan(300)
      state = await play([guest], gameId, seeded(i))
    }
    // Chơi lại: bot ngồi vào ghế trống, vẫn đủ sáu người.
    const again = await call<AutoStartResponse>(guest.db, {
      scope: 'owner',
      roomId: table.roomId,
      command: { type: 'auto.replay' },
    })
    expect((await stateOf(again.data!.gameId)).players).toHaveLength(6)
    const { data: stats } = await svc.from('auto_games').select('*').eq('game_id', gameId).single()
    expect(stats).toMatchObject({ practice: false, replay: false, humans: 2, players: 6 })
    expect(stats!.ended_at).not.toBeNull()
    await rpc(guest.db, 'leave_room', { p_room: table.roomId })
    const { data: closed } = await svc
      .from('rooms')
      .select('status')
      .eq('id', table.roomId)
      .single()
    expect(closed!.status).toBe('closed')
  })
})

describe('luyện tập', () => {
  it('phiên ẩn danh chơi trọn ván qua Đêm 2, không có hạn giờ, rồi chơi lại', async () => {
    const games = await Promise.all([6, 8, 10].map((n) => practice(n)))
    let nights = 0
    for (const [i, g] of games.entries()) {
      let state = await stateOf(g.gameId)
      expect(state).toMatchObject({
        status: 'sent',
        options: { chief: false, callDeadRoles: true },
      })
      const rng = seeded(i)
      for (let turn = 0; state.status !== 'ended'; turn++) {
        expect(turn).toBeLessThan(300)
        const { data: secret } = await svc
          .from('remote_phase_secrets')
          .select('deadline')
          .eq('game_id', g.gameId)
          .single()
        expect(secret!.deadline).toBeNull()
        state = await play([g.bot], g.gameId, rng)
        nights = Math.max(nights, state.day)
      }
      const { data: game } = await g.db.from('games').select('status').eq('id', g.gameId).single()
      expect(game!.status).toBe('ended')
      const again = await call<AutoStartResponse>(g.db, {
        scope: 'owner',
        roomId: g.roomId,
        command: { type: 'auto.replay' },
      })
      expect(again.data!.gameId).not.toBe(g.gameId)
    }
    expect(nights).toBeGreaterThan(1)
  }, 120_000)

  it('chưa gửi thì chờ mãi; ván mới đóng ván cũ; tham số sai bị từ chối', async () => {
    const first = await practice(6)
    const wait = await advance(first.db, first.gameId)
    expect(wait.data).toMatchObject({ result: 'wait', retryMs: 15_000 })
    const second = await practice(6, first.db)
    const { data: rooms } = await svc
      .from('rooms')
      .select('id,status')
      .eq('owner_id', first.uid)
      .order('created_at')
    expect(rooms).toEqual([
      { id: first.roomId, status: 'closed' },
      { id: second.roomId, status: 'locked' },
    ])
    for (const players of [3, 13])
      expect((await call(first.db, { scope: 'practice', name: 'Lan', players })).error?.code).toBe(
        'BAD_ARGS',
      )
    await rpc(first.db, 'leave_room', { p_room: second.roomId })
    const { data: left } = await svc.from('rooms').select('status').eq('id', second.roomId).single()
    expect(left!.status).toBe('closed')
  })

  it('giới hạn 20 phòng mỗi giờ, và phòng bỏ dở quá 24 giờ tự đóng', async () => {
    const { db, uid, roomId, gameId } = await practice(4)
    const old = new Date(Date.now() - 25 * 3600_000).toISOString()
    await svc.from('rooms').update({ updated_at: old }).eq('id', roomId)
    await svc.rpc('gw_close_idle_practice')
    const status = async () =>
      (await svc.from('rooms').select('status').eq('id', roomId).single()).data!.status
    expect(await status()).toBe('locked')
    await svc.from('games').update({ updated_at: old }).eq('id', gameId)
    await svc.rpc('gw_close_idle_practice')
    expect(await status()).toBe('closed')
    const made = await Promise.all(
      Array.from({ length: 22 }, () =>
        svc.rpc('create_practice_room', { p_user: uid, p_player_name: 'Lan', p_players: 4 }),
      ),
    )
    expect(made.filter((r) => r.error?.details === 'RATE_LIMITED')).toHaveLength(3)
    const open = await svc.from('rooms').select('id').eq('owner_id', uid).neq('status', 'closed')
    expect(open.data).toHaveLength(1)
    expect((await call(db, { scope: 'practice', name: 'Lan', players: 6 })).status).toBe(429)
  })
})

describe('phòng nhóm', () => {
  it('chưa đăng nhập Google hoặc đang tắt thì không tạo được', async () => {
    const args = { p_name: 'Bàn', p_player_name: 'Lan' }
    const anon = await anonClient()
    expect((await rpc(anon.db, 'create_auto_room', args)).error?.code).toBe('GOOGLE_REQUIRED')
    const host = await hostClient()
    await svc.from('app_status').update({ auto_host_enabled: false }).eq('id', true)
    try {
      expect((await rpc(host.db, 'create_auto_room', args)).error?.code).toBe('AUTO_HOST_OFF')
      const res = await call(anon.db, { scope: 'practice', name: 'Lan', players: 6 })
      expect(res.error?.code).toBe('AUTO_HOST_OFF')
      const status = await rpc<{ autoHost: boolean }>(anon.db, 'app_status', {})
      expect(status.data.autoHost).toBe(false)
    } finally {
      await svc.from('app_status').update({ auto_host_enabled: true }).eq('id', true)
    }
  })

  it('bắt đầu cần đủ người và mọi người sẵn sàng; bộ vai phải khớp', async () => {
    const table = await group(0, 1)
    const start = (counts?: object) =>
      call(table.owner.db, {
        scope: 'owner',
        roomId: table.roomId,
        command: { type: 'auto.start', ...(counts ? { counts } : {}) },
      })
    expect((await start()).error?.code).toBe('TOO_FEW')
    const guest = await joinBot(table.code, 'Khách')
    await rpc(table.owner.db, 'owner_fill_bots', { p_room: table.roomId, p_players: 5 })
    expect((await start()).error?.code).toBe('NOT_READY')
    await ready(guest)
    // Bộ vai sai không để phòng kẹt: sửa lại rồi bắt đầu được.
    expect((await start({ wolf: 1, villager: 2 })).error?.code).toBe('DECK_INVALID')
    expect((await start({ 'custom:x': 1, wolf: 1, villager: 3 })).error?.code).toBe('DECK_INVALID')
    expect((await start({ wolf: 1, villager: 4 })).status).toBe(200)
    expect((await start()).error?.code).toBe('GAME_RUNNING')
    expect(
      (await rpc(table.owner.db, 'owner_fill_bots', { p_room: table.roomId, p_players: 9 })).error
        ?.code,
    ).toBe('ROOM_LOCKED')
  })

  it('chủ phòng rời khi đang chờ: người kế nhiệm bắt đầu được dù chưa bấm Sẵn sàng', async () => {
    const table = await group(0, 1)
    const guest = await joinBot(table.code, 'Khách')
    await rpc(table.owner.db, 'leave_room', { p_room: table.roomId })
    await rpc(guest.db, 'owner_fill_bots', { p_room: table.roomId, p_players: 4 })
    const start = await call(guest.db, {
      scope: 'owner',
      roomId: table.roomId,
      command: { type: 'auto.start' },
    })
    expect(start.error).toBeUndefined()
  })

  it('người lạ không dò được số người của phòng qua lỗi bộ vai', async () => {
    const table = await group(0, 5)
    const stranger = await anonClient()
    for (const command of [{ type: 'auto.start', counts: { wolf: 1 } }, { type: 'auto.replay' }])
      expect(
        (await call(stranger.db, { scope: 'owner', roomId: table.roomId, command })).error?.code,
      ).toBe('NOT_OWNER')
  })

  it('xem vai muộn sau khi ván đã chạy vẫn được', async () => {
    const table = await group(1, 6)
    const gameId = await startGroup(table)
    await ack(table.people[0]!, gameId)
    await skipTime(gameId, 2)
    expect((await advance(table.owner.db, gameId)).data!.result).toBe('advanced')
    expect((await ack(table.people[1]!, gameId)).error).toBeUndefined()
  })

  it('chủ phòng mời ra và đóng phòng được, khách thì không', async () => {
    const table = await group(1, 4)
    const guest = table.people[1]!
    expect((await rpc(guest.db, 'owner_close', { p_room: table.roomId })).error?.code).toBe(
      'NOT_OWNER',
    )
    const self = await rpc(table.owner.db, 'owner_kick', { p_member: table.people[0]!.memberId })
    expect(self.error?.code).toBe('IS_OWNER')
    expect((await rpc(table.owner.db, 'owner_kick', { p_member: guest.memberId })).error).toBeNull()
    expect((await rpc(table.owner.db, 'owner_close', { p_room: table.roomId })).error).toBeNull()
  })
})
