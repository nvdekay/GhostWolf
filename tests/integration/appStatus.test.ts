/* Thông báo và tạm ngừng tạo phòng. Đổi trạng thái chung của DB local nên không chạy cùng lúc với E2E. */
import { afterEach, describe, expect, it } from 'vitest'
import { anonClient, hostClient, localClient, rpc, serviceClient } from './env'

interface Status {
  maintenance: boolean
  notice: { id: string; text: string } | null
}

const svc = serviceClient()
const notice = (text: string, until: string | null = null) =>
  rpc(svc, 'admin_set_notice', { p_text: text, p_until: until })
const maintenance = (on: boolean) =>
  rpc(svc, 'admin_set_maintenance', { p_on: on, p_reason: 'thử' })

afterEach(async () => {
  await maintenance(false)
  await notice('')
})

describe('trạng thái ứng dụng', () => {
  it('thông báo: người chơi đọc được, tự hết hạn, đăng lại thì đổi mã', async () => {
    const { db } = await anonClient()
    const read = async () => (await rpc<Status>(db, 'app_status', {})).data
    await notice('  Bảo trì lúc 23:00 \n', '2099-01-01')
    const first = await read()
    expect(first).toMatchObject({ maintenance: false, notice: { text: 'Bảo trì lúc 23:00' } })
    await notice('Bảo trì lúc 23:00')
    expect((await read()).notice!.id).not.toBe(first.notice!.id)
    await svc.from('app_status').update({ notice_until: '2026-01-01' }).eq('id', true)
    expect((await read()).notice).toBeNull()

    expect((await notice('x'.repeat(201))).error?.code).toBe('BAD_ARGS')
    expect((await notice('x', '2026-01-01')).error?.code).toBe('BAD_ARGS')
  })

  it('bảo trì: chặn phòng mới, phòng đang mở vẫn vào và khôi phục được', async () => {
    const [host, other, player] = await Promise.all([hostClient(), hostClient(), anonClient()])
    const args = { p_name: 'Bảo trì', p_options: { mode: 'local' } }
    const { data } = await rpc<{ room: { code: string }; recovery_key: string }>(
      host.db,
      'create_room_with_recovery',
      args,
    )
    await maintenance(true)
    expect((await rpc<Status>(player.db, 'app_status', {})).data.maintenance).toBe(true)
    for (const fn of ['create_room', 'create_room_with_recovery'])
      expect((await rpc(host.db, fn, args)).error?.code).toBe('MAINTENANCE')
    const code = data.room.code
    expect((await rpc(player.db, 'join_room', { p_code: code, p_name: 'An' })).error).toBeNull()
    const claim = { p_code: code, p_recovery_key: data.recovery_key }
    expect((await rpc(other.db, 'recover_room_host', claim)).error).toBeNull()
    await maintenance(false)
    expect((await rpc(host.db, 'create_room', args)).error).toBeNull()
  })

  it('số trên menu quản trị; bật lại trạng thái cũ không ghi thêm nhật ký', async () => {
    const badges = async () =>
      (await rpc<{ newFeedback: number; maintenance: boolean }>(svc, 'admin_badges', {})).data
    const before = await badges()
    const { db } = await anonClient()
    await rpc(db, 'submit_feedback', { p_kind: 'idea', p_body: 'x' })
    const count = async () =>
      (
        await svc
          .from('admin_actions')
          .select('id', { count: 'exact', head: true })
          .eq('action', 'maintenance_on')
      ).count!
    const logged = await count()
    await maintenance(true)
    await maintenance(true)
    expect(await count()).toBe(logged + 1)
    expect(await badges()).toEqual({ newFeedback: before.newFeedback + 1, maintenance: true })
  })

  it('người dùng chỉ đọc được trạng thái', async () => {
    const { db } = await hostClient()
    const calls: [string, object][] = [
      ['admin_app_status', {}],
      ['admin_badges', {}],
      ['admin_set_notice', { p_text: 'x' }],
      ['admin_set_maintenance', { p_on: true }],
    ]
    for (const [fn, args] of calls) expect((await db.rpc(fn, args)).error?.code, fn).toBe('42501')
    expect((await db.from('app_status').select('*')).error).not.toBeNull()
    expect((await localClient().rpc('app_status')).error).not.toBeNull()
  })
})
