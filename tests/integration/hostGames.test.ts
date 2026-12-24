/* Đếm ván của quản trò: đúng ván, đúng người, một lần; chỉ service role đọc được. */
import { randomUUID } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { hostClient, rpc, serviceClient } from './env'
import { seeded } from '../bots/brain'
import { RemoteTable } from '../bots/remoteTable'

interface Week {
  week: string
  hosts: number
  games: number
  remoteGames: number
  hostsByRemoteGames: Record<string, number>
}

const svc = serviceClient()
const counted = async (host: string) =>
  (await svc.from('host_games').select('game_id,mode').eq('host_id', host)).data!

async function game(db: SupabaseClient, mode: 'local' | 'remote') {
  const room = await rpc<{ id: string }>(db, 'create_room', { p_name: 'X', p_options: { mode } })
  const { data, error } = await svc
    .from('games')
    .insert({ room_id: room.data.id, number: 1, public_state: { day: 1, result: null } })
    .select('id')
    .single()
  if (error) throw error
  return {
    roomId: room.data.id,
    id: data.id as string,
    set: async (status: string, day: number, result: object | null = null) => {
      const r = await svc
        .from('games')
        .update({ status, public_state: { day, result } })
        .eq('id', data.id)
      if (r.error) throw r.error
    },
  }
}

describe('đếm ván của quản trò', () => {
  it('tính khi sang Đêm 2, một lần dù hoàn tác; giữ số đếm sau khi phòng bị xóa', async () => {
    const host = await hostClient()
    const g = await game(host.db, 'remote')
    await g.set('playing', 1)
    expect(await counted(host.uid)).toEqual([])
    await g.set('playing', 2)
    await g.set('playing', 1)
    await g.set('playing', 2)
    await g.set('ended', 3, { manual: false })
    expect(await counted(host.uid)).toEqual([{ game_id: g.id, mode: 'remote' }])
    await svc.from('rooms').delete().eq('id', g.roomId)
    expect(await counted(host.uid)).toHaveLength(1)
  })

  it('Ngày 1: có phe thắng thì tính, quản trò tự kết thúc thì không', async () => {
    const host = await hostClient()
    const won = await game(host.db, 'local')
    await won.set('ended', 1, { manual: false })
    const stopped = await game(host.db, 'remote')
    await stopped.set('ended', 1, { manual: true })
    expect(await counted(host.uid)).toEqual([{ game_id: won.id, mode: 'local' }])
  })

  it('ván thật qua Edge Function được tính đúng một lần', async () => {
    const table = await RemoteTable.open(['An', 'Bình', 'Chi', 'Dũng', 'Em'])
    await table.start({ wolf: 1, seer: 1, witch: 1, hunter: 1, villager: 1 })
    const rng = seeded(7)
    while ((await table.state()).status !== 'ended') await table.step(rng)
    const { data } = await svc.from('host_games').select('mode').eq('game_id', table.gameId)
    expect(data).toEqual([{ mode: 'remote' }])
  })

  it('tổng hợp theo tuần; người dùng không đọc được; xóa tài khoản là xóa số đếm', async () => {
    const week = async () => (await rpc<Week[]>(svc, 'admin_host_usage', { p_weeks: 1 })).data[0]
    const before = await week()
    const host = await hostClient()
    const rows = Array.from({ length: 5 }, (_, i) => ({
      game_id: randomUUID(),
      host_id: host.uid,
      mode: i ? 'remote' : 'local',
    }))
    expect((await svc.from('host_games').insert(rows)).error).toBeNull()
    const after = (await week())!
    expect(after.hosts - (before?.hosts ?? 0)).toBe(1)
    expect(after.games - (before?.games ?? 0)).toBe(5)
    expect(after.remoteGames - (before?.remoteGames ?? 0)).toBe(4)
    expect(after.hostsByRemoteGames['4+']! - (before?.hostsByRemoteGames['4+'] ?? 0)).toBe(1)

    expect((await rpc(host.db, 'admin_host_usage', {})).error).not.toBeNull()
    expect((await host.db.from('host_games').select('*')).error).not.toBeNull()
    expect((await rpc(host.db, 'delete_my_account', {})).error).toBeNull()
    expect(await counted(host.uid)).toEqual([])
  })
})
