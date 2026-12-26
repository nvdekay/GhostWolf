/* Một bàn từ xa hoàn chỉnh: quản trò + các bot, chơi hết ván qua Edge Function và Postgres. */
import { setTimeout as sleep } from 'node:timers/promises'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Command, GameState } from '../../supabase/functions/_shared/engine/index.ts'
import type { GameCommand } from '../../supabase/functions/_shared/commands.ts'
import { hostClient, command, playerCommand, rpc } from '../integration/env.ts'
import { chance, hostMove, type Rng } from './brain.ts'
import { answer, joinBot, openPrompt, ready, type RemoteBot } from './remotePlayer.ts'

const LOCKABLE = ['night_action', 'effect_resolution', 'day_voting']

export class RemoteTable {
  gameId = ''
  revision = 0
  readonly host: SupabaseClient
  readonly roomId: string
  readonly code: string
  readonly bots: RemoteBot[]

  private constructor(host: SupabaseClient, roomId: string, code: string, bots: RemoteBot[]) {
    this.host = host
    this.roomId = roomId
    this.code = code
    this.bots = bots
  }

  /** `names`: người chơi giả lập có máy riêng; `roomBots`: số bot quản trò thêm vào phòng. */
  static async open(
    names: string[],
    options: Record<string, unknown> = {},
    roomBots = 0,
  ): Promise<RemoteTable> {
    const { db } = await hostClient()
    const room = await rpc<{ id: string; code: string }>(db, 'create_room', {
      p_name: 'Bàn bot',
      p_options: { mode: 'remote', ...options },
    })
    if (room.error) throw new Error(room.error.message)
    const bots: RemoteBot[] = []
    for (const name of names) {
      const bot = await joinBot(room.data.code, name)
      await ready(bot)
      bots.push(bot)
    }
    for (let i = 0; i < roomBots; i++) {
      const added = await rpc(db, 'host_add_bot', { p_room: room.data.id })
      if (added.error) throw new Error(added.error.message)
    }
    const locked = await rpc(db, 'host_lock', { p_room: room.data.id })
    if (locked.error) throw new Error(locked.error.message)
    return new RemoteTable(db, room.data.id, room.data.code, bots)
  }

  async send(body: GameCommand, commandId?: string): Promise<Awaited<ReturnType<typeof command>>> {
    const res = await command(this.host, {
      scope: 'game',
      gameId: this.gameId,
      expectedRevision: this.revision,
      command: body,
      ...(commandId ? { commandId } : {}),
    })
    // Bot chơi nhanh hơn người nên có thể chạm giới hạn 60 lệnh/10 giây của mỗi ván: đợi rồi gửi lại.
    if (res.error?.code === 'RATE_LIMITED') {
      await sleep(2_000)
      return this.send(body, commandId)
    }
    if (res.data) this.revision = Math.max(this.revision, res.data.revision)
    return res
  }

  /** Như `send` nhưng server từ chối là lỗi. */
  async must(body: GameCommand) {
    const res = await this.send(body)
    if (res.error)
      throw new Error(`Quản trò (${body.type}): ${res.error.code} ${res.error.message}`)
  }

  async state(): Promise<GameState> {
    const { data, error } = await this.host
      .from('game_secrets')
      .select('state')
      .eq('game_id', this.gameId)
      .single()
    if (error) throw new Error(error.message)
    return data.state as GameState
  }

  async phase() {
    const { data, error } = await this.host
      .from('remote_phases')
      .select('kind,sequence,required_count,submitted_count')
      .eq('game_id', this.gameId)
      .single()
    if (error) throw new Error(error.message)
    return data as {
      kind: string
      sequence: number
      required_count: number
      submitted_count: number
    }
  }

  /** `accept`: chia lại tới khi vai rơi đúng người cần cho kịch bản. Ván đầu tiên hoặc chơi lại, tới hết bước mọi người xem vai và bắt đầu Đêm 1. */
  async start(counts: Record<string, number>, accept: (state: GameState) => boolean = () => true) {
    const res = await command(this.host, {
      scope: 'room',
      roomId: this.roomId,
      command: { type: this.gameId ? 'game.replay' : 'game.ensure' },
    })
    if (!res.data) throw new Error(res.error!.message)
    this.gameId = res.data.gameId
    this.revision = res.data.revision
    await this.must({ type: 'deck.set', counts })
    do await this.must({ type: 'deal' })
    while (!accept(await this.state()))
    await this.must({ type: 'send' })
    for (const bot of this.bots) {
      const ack = await playerCommand(bot.db, {
        roomId: this.roomId,
        gameId: this.gameId,
        command: { type: 'player.ackRole' },
      })
      if (ack.error) throw new Error(`${bot.name} không nhận được vai: ${ack.error.message}`)
    }
    await this.must({ type: 'start' })
  }

  /** Quản trò ghi nhận người mất kết nối rồi khóa lượt. */
  async skipFor(promptId: string) {
    await this.must({ type: 'remote.timeout', promptId, reason: 'Bot mất kết nối' })
  }

  /**
   * Đi một bước. Bước có prompt: từng bot tự trả lời (hoặc mất mạng với xác suất `afk`%)
   * rồi quản trò khóa lượt. Bước khác: quản trò điều hành.
   */
  async step(rng: Rng, afk = 0): Promise<string> {
    const phase = await this.phase()
    if (LOCKABLE.includes(phase.kind)) {
      for (const bot of this.bots) {
        const prompt = await openPrompt(bot, this.gameId)
        if (!prompt) continue
        if (chance(rng, afk)) await this.skipFor(prompt.id)
        else await answer(bot, this.gameId, prompt, rng)
      }
      await this.must({ type: 'remote.lock' })
      return phase.kind
    }
    const move: Command = hostMove(await this.state(), rng)
    await this.must(move)
    return move.type
  }
}
