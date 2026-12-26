/* Phần dùng chung của lệnh quản trò (index.ts) và quản trò tự động (auto.ts). */
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { botSubmissions, type BotKnowledge, type BotPrompt } from '../_shared/bots.ts'
import {
  cryptoRandomInt,
  publicView,
  type GameState,
  type SeatInput,
} from '../_shared/engine/index.ts'
import type { RemoteSubmission, RoomOptions } from '../_shared/remote.ts'

export class HttpError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export interface RoomRow {
  id: string
  name: string
  /** null: phòng có quản trò tự động, xem `owner_id`. */
  host_id: string | null
  owner_id: string | null
  status: 'open' | 'locked' | 'closed'
  options: RoomOptions
  current_game_id: string | null
}

export async function must<T>(
  p: PromiseLike<{ data: T | null; error: { message: string } | null }>,
  what: string,
): Promise<T> {
  const { data, error } = await p
  if (error) throw new HttpError(500, 'DB_ERROR', `${what}: ${error.message}`)
  if (data === null) throw new HttpError(404, 'NOT_FOUND', what)
  return data
}

export async function loadSeats(db: SupabaseClient, roomId: string): Promise<SeatInput[]> {
  const rows = await must<{ id: string; name: string; seat: number; device: boolean }[]>(
    db
      .from('room_members')
      .select('id,name,seat,device')
      .eq('room_id', roomId)
      .eq('status', 'active')
      .order('seat'),
    'Không đọc được danh sách người chơi',
  )
  return rows
}

export interface PromptRow {
  id: string
  member_id: string
  kind: string
  payload: BotPrompt['payload']
}

/** Lựa chọn của bot cho các prompt được giao. Bot chỉ được đưa prompt và Sổ riêng của chính nó. */
export async function botAnswers(
  db: SupabaseClient,
  gameId: string,
  rows: PromptRow[],
  submitted: RemoteSubmission[],
): Promise<RemoteSubmission[]> {
  if (!rows.length) return []
  const knowledge = await must<
    { member_id: string; kind: string; payload: BotKnowledge['payload'] }[]
  >(
    db
      .from('private_knowledge')
      .select('member_id,kind,payload')
      .eq('game_id', gameId)
      .in(
        'member_id',
        rows.map((row) => row.member_id),
      ),
    'Không đọc được Sổ riêng của bot',
  )
  return botSubmissions(
    rows.map((row) => ({ memberId: row.member_id, kind: row.kind, payload: row.payload })),
    submitted,
    knowledge.map((row) => ({ memberId: row.member_id, kind: row.kind, payload: row.payload })),
    cryptoRandomInt,
  )
}

export async function createGameRow(
  db: SupabaseClient,
  roomId: string,
  state: GameState,
): Promise<string> {
  const { data, error } = await db.rpc('create_game', {
    p_room: roomId,
    p_state: state,
    p_public: publicView(state),
  })
  if (error) throw new HttpError(500, 'DB_ERROR', error.message)
  return data as string
}
