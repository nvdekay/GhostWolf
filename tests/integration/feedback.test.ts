/* Góp ý từ trong game và các hàm quản trị quản trò/góp ý của admin-hub. */
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { anonClient, hostClient, localClient, rpc, serviceClient } from './env'

interface Item {
  id: string
  body: string
  roomCode: string | null
  roomId: string | null
  asHost: boolean
  hostId: string | null
  status: string
  note: string
  handledAt: string | null
}
interface Host {
  id: string
  email: string | null
  games: number
  remoteGames: number
  remoteThisWeek: number
  rooms: number
  openRooms: number
}

const svc = serviceClient()
const send = (db: Parameters<typeof rpc>[0], body: string, room?: string, kind = 'bug') =>
  rpc(db, 'submit_feedback', { p_kind: kind, p_body: body, p_room: room ?? null, p_client: 'UA' })
const listed = async (body: string) =>
  (await rpc<{ items: Item[] }>(svc, 'admin_list_feedback', { p_limit: 100 })).data.items.find(
    (i) => i.body === body,
  )
const newRoom = async (db: Parameters<typeof rpc>[0]) =>
  (
    await rpc<{ id: string; code: string }>(db, 'create_room', {
      p_name: 'Góp ý',
      p_options: { mode: 'local' },
    })
  ).data

describe('góp ý trong game', () => {
  it('gắn đúng phòng của người gửi, không gắn phòng người lạ', async () => {
    const [host, player, stranger] = await Promise.all([hostClient(), anonClient(), anonClient()])
    const room = await newRoom(host.db)
    await rpc(player.db, 'join_room', { p_code: room.code, p_name: 'An' })
    const text = randomUUID()
    expect((await send(host.db, `  ${text} host\n`, room.id)).error).toBeNull()
    expect((await send(player.db, `${text} player`, room.id)).error).toBeNull()
    expect((await send(stranger.db, `${text} stranger`, room.id)).error).toBeNull()

    expect(await listed(`${text} host`)).toMatchObject({
      roomCode: room.code,
      asHost: true,
      hostId: host.uid,
      status: 'new',
    })
    expect(await listed(`${text} player`)).toMatchObject({
      roomCode: room.code,
      asHost: false,
      hostId: null,
    })
    expect(await listed(`${text} stranger`)).toMatchObject({ roomCode: null, roomId: null })

    // Phòng bị dọn vẫn còn mã; người gửi xóa tài khoản thì góp ý mất theo.
    await svc.from('rooms').delete().eq('id', room.id)
    expect(await listed(`${text} host`)).toMatchObject({ roomCode: room.code, roomId: null })
    expect((await rpc(host.db, 'delete_my_account', {})).error).toBeNull()
    expect(await listed(`${text} host`)).toBeUndefined()
  })

  it('kiểm tra nội dung và giới hạn 5 góp ý mỗi giờ, kể cả gửi cùng lúc', async () => {
    const { db } = await anonClient()
    expect((await send(db, ' \n ')).error?.code).toBe('BAD_ARGS')
    expect((await send(db, 'x'.repeat(1001))).error?.code).toBe('BAD_ARGS')
    expect((await send(db, 'x', undefined, 'spam')).error?.code).toBe('BAD_ARGS')
    const codes = (await Promise.all(Array.from({ length: 7 }, () => send(db, 'x')))).map(
      (r) => r.error?.code ?? 'ok',
    )
    expect(codes.sort()).toEqual([
      'RATE_LIMITED',
      'RATE_LIMITED',
      ...Array.from({ length: 5 }, () => 'ok'),
    ])
  })

  it('đánh dấu đã xử lý, ghi chú, mở lại', async () => {
    const { db } = await anonClient()
    const text = randomUUID()
    await send(db, text, undefined, 'idea')
    const { id } = (await listed(text))!
    const update = (args: object) => rpc(svc, 'admin_update_feedback', { p_id: id, ...args })
    await update({ p_status: 'done' })
    await update({ p_note: 'đã sửa' })
    const done = await listed(text)
    expect(done).toMatchObject({ status: 'done', note: 'đã sửa' })
    expect(done!.handledAt).not.toBeNull()
    await update({ p_status: 'new' })
    expect(await listed(text)).toMatchObject({ status: 'new', note: 'đã sửa', handledAt: null })
    expect(
      (await rpc(svc, 'admin_update_feedback', { p_id: randomUUID(), p_status: 'done' })).error
        ?.code,
    ).toBe('NO_FEEDBACK')
  })
})

describe('quản trò trên trang quản trị', () => {
  it('đếm phòng, ván; che email và ghi nhật ký khi xem đủ', async () => {
    const host = await hostClient()
    const email = `quantro.${randomUUID().slice(0, 8)}@example.com`
    await svc.auth.admin.updateUserById(host.uid, { email, email_confirm: true })
    const room = await newRoom(host.db)
    const now = new Date().toISOString()
    const games = [
      { mode: 'remote', counted_at: now },
      { mode: 'local', counted_at: now },
      { mode: 'remote', counted_at: '2026-01-05' },
    ].map((g) => ({ ...g, game_id: randomUUID(), host_id: host.uid }))
    expect((await svc.from('host_games').insert(games)).error).toBeNull()

    for (const q of [email.toUpperCase(), room.code, host.uid]) {
      const { data } = await rpc<{ items: Host[] }>(svc, 'admin_list_hosts', { p_q: q })
      expect(data.items).toHaveLength(1)
      expect(data.items[0]).toMatchObject({
        id: host.uid,
        email: 'qu***@example.com',
        rooms: 1,
        openRooms: 1,
        games: 3,
        remoteGames: 2,
        remoteThisWeek: 1,
      })
      expect(JSON.stringify(data)).not.toContain(email)
    }
    const detail = await rpc<{ rooms: { code: string }[] }>(svc, 'admin_host_detail', {
      p_host: host.uid,
    })
    expect(detail.data.rooms.map((r) => r.code)).toEqual([room.code])
    expect(JSON.stringify(detail.data)).not.toContain(email)

    const full = await rpc<{ email: string }>(svc, 'admin_reveal_host_email', { p_host: host.uid })
    expect(full.data.email).toBe(email)
    const log = await svc
      .from('admin_actions')
      .select('metadata')
      .eq('action', 'reveal_email')
      .eq('metadata->>hostId', host.uid)
    expect(log.data).toEqual([{ metadata: { hostId: host.uid } }])
  })

  it('danh sách phân trang không trùng; người chơi ẩn danh không phải quản trò', async () => {
    await Promise.all([hostClient(), hostClient(), hostClient()])
    const page = (offset: number, sort: string) =>
      rpc<{ items: Host[]; nextCursor: number | null }>(svc, 'admin_list_hosts', {
        p_limit: 2,
        p_offset: offset,
        p_sort: sort,
      })
    for (const sort of ['recent', 'games', 'joined']) {
      const first = (await page(0, sort)).data
      const second = (await page(first.nextCursor!, sort)).data
      expect(new Set([...first.items, ...second.items].map((h) => h.id)).size).toBe(
        first.items.length + second.items.length,
      )
    }
    expect((await page(0, 'bogus')).error?.code).toBe('BAD_ARGS')
    const player = await anonClient()
    expect((await rpc(svc, 'admin_host_detail', { p_host: player.uid })).error?.code).toBe(
      'NO_HOST',
    )
  })

  it('người dùng không đọc được góp ý và không gọi được hàm quản trị', async () => {
    const host = await hostClient()
    const calls: [string, Record<string, unknown>][] = [
      ['admin_list_feedback', {}],
      ['admin_update_feedback', { p_id: randomUUID() }],
      ['admin_list_hosts', {}],
      ['admin_host_detail', { p_host: host.uid }],
      ['admin_reveal_host_email', { p_host: host.uid }],
      ['gw_admin_host', { p_host: host.uid }],
    ]
    for (const [fn, args] of calls) expect((await rpc(host.db, fn, args)).error, fn).not.toBeNull()
    expect((await host.db.from('feedback').select('*')).error).not.toBeNull()
    expect((await send(localClient(), 'x')).error).not.toBeNull()
  })
})
