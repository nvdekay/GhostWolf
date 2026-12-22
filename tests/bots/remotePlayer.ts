/* Bot chơi từ xa qua backend thật (Supabase local): chỉ dùng quyền của một người chơi bình thường. */
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PromptPayload } from '../../supabase/functions/_shared/remote.ts'
import { anonClient, playerCommand, rpc } from '../integration/env.ts'
import { answerPrompt, type Rng } from './brain.ts'

export interface OpenPrompt {
  id: string
  kind: string
  phase_sequence: number
  payload: PromptPayload
}

export interface RemoteBot {
  db: SupabaseClient
  name: string
  memberId: string
  roomId: string
}

export async function joinBot(code: string, name: string): Promise<RemoteBot> {
  const { db } = await anonClient()
  const joined = await rpc<{ id: string; room_id: string }>(db, 'join_room', {
    p_code: code,
    p_name: name,
  })
  if (joined.error) throw new Error(`${name} không vào được phòng: ${joined.error.message}`)
  return { db, name, memberId: joined.data.id, roomId: joined.data.room_id }
}

export async function ready(bot: RemoteBot) {
  const res = await playerCommand(bot.db, {
    roomId: bot.roomId,
    command: { type: 'player.ready', ready: true },
  })
  if (res.error) throw new Error(`${bot.name} không sẵn sàng được: ${res.error.message}`)
}

export async function openPrompt(bot: RemoteBot, gameId: string): Promise<OpenPrompt | null> {
  const { data, error } = await bot.db
    .from('game_prompts')
    .select('id,kind,phase_sequence,payload')
    .eq('game_id', gameId)
    .eq('member_id', bot.memberId)
    .eq('status', 'open')
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data as OpenPrompt | null
}

/** Trả lời một prompt như người thật; ném lỗi nếu server từ chối lựa chọn hợp lệ. */
export async function answer(bot: RemoteBot, gameId: string, prompt: OpenPrompt, rng: Rng) {
  const payload = answerPrompt(prompt.kind, prompt.payload, rng)
  const res = await playerCommand(bot.db, {
    roomId: bot.roomId,
    gameId,
    command:
      prompt.kind === 'vote'
        ? {
            type: 'vote.submit',
            phaseSequence: prompt.phase_sequence,
            candidateId: payload.targets?.[0] ?? null,
          }
        : {
            type: 'action.submit',
            promptId: prompt.id,
            phaseSequence: prompt.phase_sequence,
            payload,
          },
  })
  if (res.error)
    throw new Error(
      `${bot.name} (${prompt.kind}) bị từ chối: ${res.error.code} ${res.error.message}`,
    )
  return payload
}
