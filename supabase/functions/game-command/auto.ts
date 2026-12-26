// Quản trò tự động (docs/bot-host.md). Máy người chơi chỉ hỏi "tới lúc chưa"; giờ, lựa chọn và bước
// kế tiếp đều do server quyết, nên gọi sớm, gọi dồn hay gọi giả đều vô hại.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type {
  AdvanceResponse,
  AutoStartResponse,
  CommandRequest,
  OwnerCommand,
} from '../_shared/commands.ts'
import {
  autoProjection,
  autoStep,
  decide,
  REOPEN_SECONDS,
  type AutoSeats,
} from '../_shared/director.ts'
import {
  applyCommand,
  assignmentRows,
  createGame,
  cryptoRandomInt,
  deckProblem,
  MIN_PLAYERS,
  publicView,
  suggestCounts,
  type Counts,
  type GameState,
} from '../_shared/engine/index.ts'
import { DEFAULT_REMOTE_SETTINGS, type RemoteSubmission } from '../_shared/remote.ts'
import {
  botAnswers,
  createGameRow,
  HttpError,
  loadSeats,
  must,
  type PromptRow,
  type RoomRow,
} from './shared.ts'

/** Phòng nhóm ban đêm luôn hẹn cùng một khoảng: số khác nhau là lộ lượt của người hay của bot. */
const NIGHT_RETRY_MS = 1_500
const IDLE_RETRY_MS = 15_000

/** Mỗi phase có đúng một mã lệnh, nên nhiều máy gọi cùng lúc chỉ ghi được một lần. */
async function phaseCommandId(gameId: string, sequence: number): Promise<string> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${gameId}:${sequence}`)),
  ).slice(0, 16)
  bytes[6] = (bytes[6]! & 0x0f) | 0x80
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

/** Lỗi nghiệp vụ của RPC (mã ở `details`) thành phản hồi 4xx. */
function rpcError(error: { details?: string; message: string }): HttpError {
  if (!error.details) return new HttpError(500, 'DB_ERROR', error.message)
  const status = error.details === 'NOT_OWNER' ? 403 : error.details === 'RATE_LIMITED' ? 429 : 409
  return new HttpError(status, error.details, error.message)
}

interface GameJoin {
  room_id: string
  revision: number
  status: string
  room: Pick<RoomRow, 'owner_id' | 'status' | 'options' | 'current_game_id'>
}

const ms = (value: string) => new Date(value).getTime()

export async function advance(
  db: SupabaseClient,
  userId: string,
  req: Extract<CommandRequest, { scope: 'advance' }>,
): Promise<AdvanceResponse> {
  const { gameId } = req
  const [game, phase, secret, { state }, prompts] = await Promise.all([
    must<GameJoin>(
      db
        .from('games')
        .select(
          'room_id,revision,status,room:rooms!games_room_id_fkey(owner_id,status,options,current_game_id)',
        )
        .eq('id', gameId)
        .maybeSingle() as unknown as PromiseLike<{
        data: GameJoin | null
        error: { message: string } | null
      }>,
      'Không tìm thấy ván',
    ),
    must<{ sequence: number; kind: string; started_at: string }>(
      db
        .from('remote_phases')
        .select('sequence,kind,started_at')
        .eq('game_id', gameId)
        .maybeSingle(),
      'Không tìm thấy lượt',
    ),
    must<{ not_before: string | null; deadline: string | null; hidden: boolean }>(
      db
        .from('remote_phase_secrets')
        .select('not_before,deadline,hidden')
        .eq('game_id', gameId)
        .maybeSingle(),
      'Không tìm thấy lượt',
    ),
    must<{ state: GameState }>(
      db.from('game_secrets').select('state').eq('game_id', gameId).maybeSingle(),
      'Không đọc được trạng thái ván',
    ),
    must<PromptRow[]>(
      db
        .from('game_prompts')
        .select('id,member_id,kind,payload')
        .eq('game_id', gameId)
        .eq('phase_sequence', req.sequence),
      'Không đọc được prompt',
    ),
  ])
  const { room } = game
  const promptIds = prompts.map((prompt) => prompt.id)
  const [members, rows, viewed] = await Promise.all([
    must<{ id: string; user_id: string | null }[]>(
      db
        .from('room_members')
        .select('id,user_id')
        .eq('room_id', game.room_id)
        .eq('status', 'active')
        .eq('bot', false),
      'Không đọc được danh sách người chơi',
    ),
    promptIds.length
      ? must<
          {
            prompt_id: string
            member_id: string
            payload: RemoteSubmission['payload']
            submitted_at: string
          }[]
        >(
          db
            .from('game_action_submissions')
            .select('prompt_id,member_id,payload,submitted_at')
            .in('prompt_id', promptIds),
          'Không đọc được hành động',
        )
      : [],
    state.status === 'sent'
      ? must<{ member_id: string }[]>(
          db
            .from('assignments')
            .select('member_id')
            .eq('game_id', gameId)
            .not('viewed_at', 'is', null),
          'Không đọc được xác nhận vai',
        )
      : [],
  ])
  // Kiểm tra quyền trước khi trả bất cứ thông tin nào về ván.
  if (!room.owner_id || !members.some((m) => m.user_id === userId))
    throw new HttpError(403, 'NOT_MEMBER', 'Bạn không ở trong phòng này.')
  if (room.status === 'closed') throw new HttpError(409, 'ROOM_CLOSED', 'Phòng đã đóng.')

  const now = Date.now()
  const reply = (
    result: AdvanceResponse['result'],
    retryMs: number,
    sequence = phase.sequence,
  ) => ({
    result,
    sequence,
    retryMs,
    now: Date.now(),
  })
  if (
    phase.sequence !== req.sequence ||
    room.current_game_id !== gameId ||
    !['sent', 'playing'].includes(state.status)
  )
    return reply('stale', IDLE_RETRY_MS)

  const seats: AutoSeats = { humans: new Set(members.map((m) => m.id)) }
  const waiting = [...seats.humans]
  const afk = await must<{ member_id: string; streak: number }[]>(
    db.from('auto_afk').select('member_id,streak').in('member_id', waiting),
    'Không đọc được trạng thái vắng mặt',
  )
  const submissions = rows.map((row) => ({ memberId: row.member_id, payload: row.payload }))
  const decision = decide({
    state,
    phase: {
      kind: phase.kind,
      startedAt: ms(phase.started_at),
      notBefore: secret.not_before ? ms(secret.not_before) : 0,
      deadline: secret.deadline ? ms(secret.deadline) : null,
    },
    prompts: prompts.map((prompt) => ({ memberId: prompt.member_id, kind: prompt.kind })),
    submissions: rows.map((row) => ({
      memberId: row.member_id,
      at: ms(row.submitted_at),
      target: row.payload.targets?.[0] ?? null,
    })),
    seats,
    acked: new Set(viewed.map((row) => row.member_id)),
    afk: new Map(afk.map((row) => [row.member_id, row.streak])),
    now,
  })

  if (decision.kind === 'wait') {
    if (secret.hidden && seats.humans.size > 1) return reply('wait', NIGHT_RETRY_MS)
    return reply(
      'wait',
      decision.until === null
        ? IDLE_RETRY_MS
        : Math.min(5_000, Math.max(150, decision.until - now + 50)),
    )
  }
  if (decision.kind === 'reopen') {
    const { error } = await db.rpc('auto_reopen_phase', {
      p_game: gameId,
      p_sequence: phase.sequence,
      p_seconds: REOPEN_SECONDS,
    })
    if (error) throw rpcError(error)
    return reply('wait', NIGHT_RETRY_MS)
  }

  const answered = new Set(submissions.map((row) => row.memberId))
  const skipped = new Set(decision.skipped)
  const botRows = prompts.filter(
    (prompt) => !answered.has(prompt.member_id) && !skipped.has(prompt.member_id),
  )
  const step = autoStep(
    state,
    [
      ...submissions,
      ...decision.skipped.map((memberId) => ({
        memberId,
        payload: { targets: [], timeout: true },
      })),
      ...(await botAnswers(db, gameId, botRows, submissions)),
    ],
    seats,
    cryptoRandomInt,
  )
  if (step.rejected)
    console.warn(
      JSON.stringify({ level: 'warn', fn: 'game-command', gameId, code: `AUTO_${step.rejected}` }),
    )
  const next = step.states.at(-1)!
  const { data, error } = await db.rpc('commit_game', {
    p_game: gameId,
    p_expected_revision: game.revision,
    p_command_id: await phaseCommandId(gameId, phase.sequence),
    p_state: next,
    p_public: publicView(next),
    p_remote: autoProjection(
      step.states,
      { ...DEFAULT_REMOTE_SETTINGS, ...room.options },
      seats,
      cryptoRandomInt,
    ),
  })
  if (error) {
    // Máy khác vừa chuyển bước xong: không phải lỗi, chỉ cần tải lại.
    if (error.details === 'REVISION_CONFLICT') return reply('stale', 0, phase.sequence + 1)
    if (error.details === 'RATE_LIMITED') return reply('wait', NIGHT_RETRY_MS)
    throw new HttpError(500, 'DB_ERROR', error.message)
  }
  // Bấm "tiếp tục" hay xem vai chậm không tính là bỏ lượt.
  if (
    skipped.size &&
    prompts.some((prompt) => prompt.kind !== 'continue') &&
    !(data as { duplicate: boolean }).duplicate
  )
    await db.rpc('auto_note_afk', { p_members: decision.skipped })
  return reply('advanced', 0, phase.sequence + 1)
}

/** Tạo ván, chia và gửi vai trong một lần gọi. Phòng phải đã chốt. */
async function deal(
  db: SupabaseClient,
  room: RoomRow,
  counts: Counts | undefined,
): Promise<AutoStartResponse> {
  const seats = await loadSeats(db, room.id)
  const deck = counts ?? suggestCounts(seats.length).counts
  const problem = deckProblem(deck, seats.length, [])
  if (problem) throw new HttpError(422, 'DECK_INVALID', problem)
  const setup = createGame(room.name, room.options, deck, [])
  const gameId = await createGameRow(db, room.id, setup)
  const state = (['deal', 'send'] as const).reduce(
    (s, type) => applyCommand(s, { type }, { randomInt: cryptoRandomInt, seats }),
    setup,
  )
  const humans = await must<{ id: string }[]>(
    db
      .from('room_members')
      .select('id')
      .eq('room_id', room.id)
      .eq('status', 'active')
      .eq('bot', false),
    'Không đọc được danh sách người chơi',
  )
  const { error } = await db.rpc('commit_game', {
    p_game: gameId,
    p_expected_revision: 0,
    p_command_id: await phaseCommandId(gameId, 0),
    p_state: state,
    p_public: publicView(state),
    p_assignments: assignmentRows(state),
    p_remote: autoProjection(
      [state],
      { ...DEFAULT_REMOTE_SETTINGS, ...room.options },
      { humans: new Set(humans.map((m) => m.id)) },
      cryptoRandomInt,
    ),
  })
  if (error && error.details !== 'REVISION_CONFLICT')
    throw new HttpError(500, 'DB_ERROR', error.message)
  return { roomId: room.id, gameId }
}

export async function startPractice(
  db: SupabaseClient,
  userId: string,
  req: Extract<CommandRequest, { scope: 'practice' }>,
): Promise<AutoStartResponse> {
  const created = await db.rpc('create_practice_room', {
    p_user: userId,
    p_player_name: req.name,
    p_players: req.players,
  })
  if (created.error) throw rpcError(created.error)
  return lockAndDeal(db, userId, (created.data as RoomRow).id, 0, undefined)
}

async function lockAndDeal(
  db: SupabaseClient,
  userId: string,
  roomId: string,
  players: number,
  counts: Counts | undefined,
) {
  const locked = await db.rpc('auto_lock_room', {
    p_room: roomId,
    p_user: userId,
    p_players: players,
  })
  if (locked.error) throw rpcError(locked.error)
  return deal(db, locked.data as RoomRow, counts)
}

export async function ownerCommand(
  db: SupabaseClient,
  userId: string,
  roomId: string,
  command: OwnerCommand,
): Promise<AutoStartResponse> {
  const room = await must<{ owner_id: string | null; current_game_id: string | null }>(
    db.from('rooms').select('owner_id,current_game_id').eq('id', roomId).maybeSingle(),
    'Không tìm thấy phòng',
  )
  // Trước mọi câu trả lời khác: người lạ không được dò số người hay ván của phòng.
  if (!room.owner_id || room.owner_id !== userId)
    throw new HttpError(403, 'NOT_OWNER', 'Chỉ chủ phòng mới làm được việc này.')
  if (command.type === 'auto.start') {
    if (command.counts) {
      // Bộ vai sai phải bị từ chối khi phòng còn mở, để chủ phòng sửa rồi bắt đầu lại.
      const seats = await loadSeats(db, roomId)
      const problem = deckProblem(command.counts, seats.length, [])
      if (problem && seats.length >= MIN_PLAYERS) throw new HttpError(422, 'DECK_INVALID', problem)
    }
    return lockAndDeal(db, userId, roomId, 0, command.counts)
  }
  // Chơi lại: cùng số ghế và bộ vai; bot ngồi vào chỗ người đã rời.
  if (!room.current_game_id) throw new HttpError(409, 'NOT_ENDED', 'Phòng chưa có ván nào.')
  const { state: last } = await must<{ state: GameState }>(
    db.from('game_secrets').select('state').eq('game_id', room.current_game_id).maybeSingle(),
    'Không đọc được ván cũ',
  )
  return lockAndDeal(db, userId, roomId, last.players.length, last.counts)
}
