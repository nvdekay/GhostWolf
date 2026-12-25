/* Khóa tài khoản quản trò từ admin-hub. */
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { anonClient, hostClient, rpc, serviceClient } from './env'

interface Host {
  host: { ban: { until: string | null; reason: string } | null }
}

const svc = serviceClient()
const args = { p_name: 'Khóa', p_options: { mode: 'local' } }
const create = (db: SupabaseClient) => rpc<{ id: string; code: string }>(db, 'create_room', args)
const ban = (host: string, until: string | null = null, reason = 'spam') =>
  rpc<{ closedRooms: number }>(svc, 'admin_ban_host', {
    p_host: host,
    p_until: until,
    p_reason: reason,
  })
const banOf = async (host: string) =>
  (await rpc<Host>(svc, 'admin_host_detail', { p_host: host })).data.host.ban

describe('khóa tài khoản quản trò', () => {
  it('đóng mọi phòng đang mở, chặn tạo phòng, nhận quyền và tự xóa; mở khóa thì dùng lại được', async () => {
    const [host, other, player] = await Promise.all([hostClient(), hostClient(), anonClient()])
    const mine = [(await create(host.db)).data, (await create(host.db)).data]
    const theirs = await rpc<{ room: { id: string; code: string }; recovery_key: string }>(
      other.db,
      'create_room_with_recovery',
      args,
    )
    await rpc(player.db, 'join_room', { p_code: mine[0]!.code, p_name: 'An' })

    expect((await ban(host.uid)).data.closedRooms).toBe(2)
    const rooms = await svc.from('rooms').select('status').eq('host_id', host.uid)
    expect(rooms.data!.map((r) => r.status)).toEqual(['closed', 'closed'])
    const members = await svc.from('room_members').select('status').eq('room_id', mine[0]!.id)
    expect(members.data!.every((m) => m.status === 'closed')).toBe(true)
    const kept = await svc.from('rooms').select('status').eq('id', theirs.data.room.id).single()
    expect(kept.data!.status).toBe('open')

    const blocked = await create(host.db)
    expect(blocked.error?.code).toBe('ACCOUNT_LOCKED')
    expect(blocked.error?.message).not.toContain('spam')
    expect((await rpc(host.db, 'create_room_with_recovery', args)).error?.code).toBe(
      'ACCOUNT_LOCKED',
    )
    const claim = { p_code: theirs.data.room.code, p_recovery_key: theirs.data.recovery_key }
    expect((await rpc(host.db, 'recover_room_host', claim)).error?.code).toBe('ACCOUNT_LOCKED')
    expect((await rpc(host.db, 'delete_my_account', {})).error?.code).toBe('ACCOUNT_LOCKED')
    // Vẫn làm người chơi được.
    const joined = await rpc(host.db, 'join_room', { p_code: theirs.data.room.code, p_name: 'Bi' })
    expect(joined.error).toBeNull()

    expect(await banOf(host.uid)).toMatchObject({ until: null, reason: 'spam' })
    const unban = () => rpc(svc, 'admin_unban_host', { p_host: host.uid, p_reason: 'nhầm' })
    expect((await unban()).error).toBeNull()
    expect((await unban()).error?.code).toBe('NOT_BANNED')
    expect(await banOf(host.uid)).toBeNull()
    expect((await create(host.db)).error).toBeNull()

    const log = await svc
      .from('admin_actions')
      .select('action,reason')
      .eq('metadata->>hostId', host.uid)
      .order('id')
    expect(log.data).toEqual([
      { action: 'ban_host', reason: 'spam' },
      { action: 'unban_host', reason: 'nhầm' },
    ])
  })

  it('khóa có thời hạn tự hết; lời báo ghi giờ Việt Nam', async () => {
    const host = await hostClient()
    await ban(host.uid, '2099-01-01T17:30:00Z')
    expect((await create(host.db)).error?.message).toContain('00:30 02/01/2099')
    await svc.from('host_bans').update({ banned_until: '2026-01-01' }).eq('host_id', host.uid)
    expect(await banOf(host.uid)).toBeNull()
    expect((await create(host.db)).error).toBeNull()
  })

  it('tạo phòng cùng lúc với lệnh khóa: không phòng nào còn mở', async () => {
    for (let i = 0; i < 5; i++) {
      const host = await hostClient()
      await Promise.all([create(host.db), create(host.db), ban(host.uid), create(host.db)])
      const open = await svc
        .from('rooms')
        .select('id')
        .eq('host_id', host.uid)
        .neq('status', 'closed')
      expect(open.data).toEqual([])
    }
  })

  it('kiểm tra tham số; người dùng không gọi được', async () => {
    const [host, player] = await Promise.all([hostClient(), anonClient()])
    expect((await ban(host.uid, null, '  ')).error?.code).toBe('BAD_ARGS')
    expect((await ban(host.uid, '2026-01-01')).error?.code).toBe('BAD_ARGS')
    expect((await ban(player.uid)).error?.code).toBe('NO_HOST')
    for (const fn of ['admin_ban_host', 'admin_unban_host', 'gw_require_not_banned'])
      expect(
        (
          await host.db.rpc(
            fn,
            fn === 'gw_require_not_banned'
              ? { p_user: host.uid }
              : {
                  p_host: host.uid,
                  p_reason: 'x',
                  ...(fn === 'admin_ban_host' && { p_until: null }),
                },
          )
        ).error?.code,
        fn,
      ).toBe('42501')
    expect((await host.db.from('host_bans').select('*')).error).not.toBeNull()
  })
})
