/* Quản trò phải có tài khoản Google; người chơi vẫn ẩn danh. */
import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { anonClient, hostClient, localClient, rpc, serviceClient } from './env'

const room = { p_name: 'Phòng', p_options: {} }

describe('tài khoản quản trò', () => {
  it('phiên ẩn danh không tạo được phòng nhưng vẫn vào chơi được', async () => {
    const anon = await anonClient()
    for (const fn of ['create_room', 'create_room_with_recovery'])
      expect((await rpc(anon.db, fn, room)).error?.code).toBe('GOOGLE_REQUIRED')

    const host = await hostClient()
    const created = await rpc<{ id: string; code: string }>(host.db, 'create_room', room)
    expect(created.error).toBeNull()
    const joined = await rpc(anon.db, 'join_room', { p_code: created.data.code, p_name: 'An' })
    expect(joined.error).toBeNull()
  })

  it('không tự nâng quyền được: metadata do client ghi và tài khoản mật khẩu không tính', async () => {
    const anon = await anonClient()
    await anon.db.auth.updateUser({
      data: { provider: 'google', providers: ['google'], app_metadata: { providers: ['google'] } },
    })
    expect((await rpc(anon.db, 'create_room', room)).error?.code).toBe('GOOGLE_REQUIRED')

    const db = localClient()
    const signup = await db.auth.signUp({
      email: `${randomUUID()}@example.com`,
      password: randomUUID(),
    })
    expect(signup.data.session).not.toBeNull()
    expect((await rpc(db, 'create_room', room)).error?.code).toBe('GOOGLE_REQUIRED')
    expect((await rpc(db, 'gw_require_host_account', {})).error).not.toBeNull()
  })

  it('chỉ tài khoản Google dùng được mã khôi phục; phòng cũ của phiên ẩn danh vẫn đóng được', async () => {
    const host = await hostClient()
    const { data } = await rpc<{ room: { id: string; code: string }; recovery_key: string }>(
      host.db,
      'create_room_with_recovery',
      room,
    )
    const anon = await anonClient()
    const claim = { p_code: data.room.code, p_recovery_key: data.recovery_key }
    expect((await rpc(anon.db, 'recover_room_host', claim)).error?.code).toBe('GOOGLE_REQUIRED')

    // Phòng tạo trước khi có luật này: host là phiên ẩn danh.
    await serviceClient().from('rooms').update({ host_id: anon.uid }).eq('id', data.room.id)
    expect((await rpc(anon.db, 'host_close', { p_room: data.room.id })).error).toBeNull()
  })

  it('xóa tài khoản: đóng phòng trước, rồi xóa hết dữ liệu của mình và chỉ của mình', async () => {
    const svc = serviceClient()
    const host = await hostClient()
    const other = await hostClient()
    const mine = await rpc<{ id: string }>(host.db, 'create_room', room)
    const theirs = await rpc<{ id: string }>(other.db, 'create_room', room)
    const role = await host.db
      .from('custom_roles')
      .insert({ name: 'Vai thử', team: 'village' })
      .select('id')
      .single()
    expect(role.error).toBeNull()
    const preset = await host.db
      .from('role_presets')
      .insert({ name: 'Bộ', counts: { [`custom:${role.data!.id}`]: 1 } })
    expect(preset.error).toBeNull()

    expect((await rpc(host.db, 'delete_my_account', {})).error?.code).toBe('ROOMS_OPEN')
    await rpc(host.db, 'host_close', { p_room: mine.data.id })
    expect((await rpc(host.db, 'delete_my_account', {})).error).toBeNull()

    expect((await svc.auth.admin.getUserById(host.uid)).data.user).toBeNull()
    for (const table of ['custom_roles', 'role_presets']) {
      const left = await svc.from(table).select('id').eq('owner_id', host.uid)
      expect(left.data).toEqual([])
    }
    const rooms = await svc.from('rooms').select('id').in('id', [mine.data.id, theirs.data.id])
    expect(rooms.data).toEqual([{ id: theirs.data.id }])
    // Token cũ còn hạn cũng không tạo lại được gì.
    expect((await rpc(host.db, 'create_room', room)).error?.code).toBe('GOOGLE_REQUIRED')
  })

  it('khách chưa có phiên không gọi được xóa tài khoản', async () => {
    expect((await rpc(localClient(), 'delete_my_account', {})).error).not.toBeNull()
  })
})
