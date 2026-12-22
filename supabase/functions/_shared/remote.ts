import {
  availableTargets,
  currentStep,
  eligibleVoters,
  isPack,
  seerSeesWolf,
  stepActors,
  stepInfo,
  voteCandidates,
  witchCanHeal,
  type GameState,
  type RuleOptions,
  type Command,
} from './engine/index.ts'

export type RoomMode = 'local' | 'remote'

export interface RemoteSettings {
  mode: RoomMode
  discussionSeconds: number
  nightActionSeconds: number
  voteSeconds: number
  allowVoteChange: boolean
  revealIndividualVotes: boolean
  autoAdvance: boolean
  revealWolfChatAfterGame: boolean
}

export type RoomOptions = RuleOptions & RemoteSettings

export const DEFAULT_REMOTE_SETTINGS: RemoteSettings = {
  mode: 'local',
  discussionSeconds: 300,
  nightActionSeconds: 45,
  voteSeconds: 60,
  allowVoteChange: true,
  revealIndividualVotes: false,
  autoAdvance: false,
  revealWolfChatAfterGame: true,
}

export type RemotePhaseKind =
  | 'lobby'
  | 'role_confirmation'
  | 'night_action'
  | 'night_review'
  | 'day_announcement'
  | 'effect_resolution'
  | 'day_discussion'
  | 'day_voting'
  | 'vote_result'
  | 'game_result'

export interface PromptTarget {
  id: string
  name: string
}

export interface PromptPayload {
  title: string
  instructions: string
  min: number
  max: number
  targets: PromptTarget[]
  wolfVictim?: PromptTarget | null
  healAvailable?: boolean
  poisonAvailable?: boolean
}

export interface PromptProjection {
  memberId: string
  kind: string
  payload: PromptPayload
}

export interface RemoteProjection {
  kind: RemotePhaseKind
  step: string | null
  durationSeconds: number | null
  prompts: PromptProjection[]
  wolfMembers: string[]
  requiredCount: number
  knowledge: PrivateProjection[]
  notices: PrivateProjection[]
}

export interface PrivateProjection {
  memberId: string
  kind: string
  day: number
  payload: Record<string, unknown>
}

export interface RemoteSubmission {
  memberId: string
  /** `timeout`: quản trò bỏ lượt hộ người mất kết nối. */
  payload: { targets?: string[]; heal?: boolean; poison?: string | null; timeout?: boolean }
}

/**
 * Thông tin riêng phải bỏ khi trạng thái lùi lại (hoàn tác, reset). Ban đêm, projection ghi lại
 * đủ thông tin còn đúng của chính đêm đó nên xóa từ đêm này; ban ngày chỉ xóa các ngày sau.
 */
export function privatePrune(s: GameState): { fromDay: number; charmed: string[] } {
  return {
    fromDay: s.phase === 'night' ? s.day : s.day + 1,
    charmed: s.players.filter((p) => p.charmed).map((p) => p.id),
  }
}

/** Tổng hợp lựa chọn riêng thành đúng command mà engine hiện tại hiểu. */
export function aggregateRemoteAction(
  state: GameState,
  submissions: RemoteSubmission[],
): Command[] {
  if (state.effects.length > 0) {
    const effect = state.effects[0]!
    const target = submissions[0]?.payload.targets?.[0] ?? null
    return [{ type: 'effect.resolve', effectId: effect.id, target }]
  }
  const step = currentStep(state)
  if (!step || !state.night) return []
  const base = { step, stepIndex: state.night.step }
  if (step === 'seer' && state.night.actions.seer) return [{ type: 'night.sleep', ...base }]
  if (step === 'wolf') {
    const tally = new Map<string, number>()
    for (const submission of submissions) {
      const target = submission.payload.targets?.[0]
      if (target) tally.set(target, (tally.get(target) ?? 0) + 1)
    }
    const max = Math.max(0, ...tally.values())
    const top = [...tally].filter(([, count]) => count === max).map(([id]) => id)
    return [
      top.length === 1
        ? { type: 'night.act', ...base, targets: top }
        : { type: 'night.act', ...base, targets: [], timeout: true },
    ]
  }
  const payload = submissions[0]?.payload
  const targets = step === 'witch' ? [] : (payload?.targets ?? [])
  // Trùng mục tiêu là dữ liệu sai: bỏ lượt thay vì để engine từ chối và kẹt cả ván.
  const broken = new Set(targets).size !== targets.length
  if (!payload || payload.timeout || broken)
    return [{ type: 'night.act', ...base, targets: [], timeout: true }]
  const action: Extract<Command, { type: 'night.act' }> = {
    type: 'night.act',
    ...base,
    targets,
    ...(step === 'witch' ? { heal: !!payload.heal, poison: payload.poison ?? null } : {}),
  }
  return [action]
}

/** Tổng hợp phiếu riêng; phiếu Trưởng làng được engine cộng thêm đúng một lần. */
export function aggregateRemoteVote(state: GameState, submissions: RemoteSubmission[]): Command {
  const votes: Record<string, number> = {}
  let chiefVote: string | null = null
  for (const submission of submissions) {
    const target = submission.payload.targets?.[0]
    if (!target) continue
    votes[target] = (votes[target] ?? 0) + 1
    if (state.players.find((player) => player.id === submission.memberId)?.chief) chiefVote = target
  }
  return Object.keys(votes).length
    ? { type: 'vote.tally', votes, chiefVote }
    : { type: 'vote.skip' }
}

export type PlayerCommand =
  | { type: 'player.ready'; ready: boolean }
  | { type: 'player.ackRole' }
  | {
      type: 'action.submit'
      promptId: string
      phaseSequence: number
      payload: { targets?: string[]; heal?: boolean; poison?: string | null }
    }
  | {
      type: 'vote.submit'
      phaseSequence: number
      candidateId: string | null
    }
  | {
      type: 'chat.send'
      channel: 'lobby' | 'public' | 'wolves'
      body: string
      replyTo?: string
    }

export interface PlayerCommandRequest {
  roomId: string
  gameId?: string
  commandId: string
  sessionId: string
  command: PlayerCommand
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function parsePlayerCommand(value: unknown): PlayerCommand | null {
  if (!isRecord(value) || typeof value.type !== 'string') return null
  switch (value.type) {
    case 'player.ready':
      return typeof value.ready === 'boolean' ? (value as unknown as PlayerCommand) : null
    case 'player.ackRole':
      return { type: 'player.ackRole' }
    case 'action.submit': {
      if (
        !UUID.test(String(value.promptId ?? '')) ||
        !Number.isInteger(value.phaseSequence) ||
        !isRecord(value.payload)
      )
        return null
      const payload = value.payload
      if (
        payload.targets !== undefined &&
        (!Array.isArray(payload.targets) ||
          payload.targets.length > 4 ||
          !payload.targets.every((id) => UUID.test(String(id))))
      )
        return null
      if (payload.heal !== undefined && typeof payload.heal !== 'boolean') return null
      if (
        payload.poison !== undefined &&
        payload.poison !== null &&
        !UUID.test(String(payload.poison))
      )
        return null
      return value as unknown as PlayerCommand
    }
    case 'vote.submit':
      return Number.isInteger(value.phaseSequence) &&
        (value.candidateId === null || UUID.test(String(value.candidateId)))
        ? (value as unknown as PlayerCommand)
        : null
    case 'chat.send':
      return ['lobby', 'public', 'wolves'].includes(String(value.channel)) &&
        typeof value.body === 'string' &&
        value.body.trim().length > 0 &&
        value.body.length <= 500 &&
        (value.replyTo === undefined || UUID.test(String(value.replyTo)))
        ? (value as unknown as PlayerCommand)
        : null
    default:
      return null
  }
}

function publicTarget(p: GameState['players'][number]): PromptTarget {
  return { id: p.id, name: p.name }
}

/**
 * Chiếu state engine thành state điều phối remote. Hàm thuần này không chứa database/realtime;
 * Edge Function ghi projection trong cùng transaction với state engine.
 */
export function remoteProjection(s: GameState, settings: RemoteSettings): RemoteProjection {
  const knowledge: PrivateProjection[] = []
  const notices: PrivateProjection[] = []
  if (s.status === 'playing' || s.status === 'ended') {
    const cupid = s.night?.actions.cupid
    if (cupid) {
      for (const [memberId, partnerId] of [
        [cupid[0], cupid[1]],
        [cupid[1], cupid[0]],
      ] as const) {
        const partner = s.players.find((player) => player.id === partnerId)
        if (partner)
          knowledge.push({
            memberId,
            kind: 'lover',
            day: s.day,
            payload: { partnerId, summary: `Bạn được ghép đôi với ${partner.name}.` },
          })
      }
    }
    const seerTarget = s.night?.actions.seer
    if (seerTarget) {
      const target = s.players.find((player) => player.id === seerTarget)
      for (const actor of s.players.filter((player) => player.roleId === 'seer' && player.device))
        if (target)
          knowledge.push({
            memberId: actor.id,
            kind: 'seer',
            day: s.day,
            payload: {
              targetId: target.id,
              wolf: seerSeesWolf(s, target.roleId),
              summary: `${target.name}: ${seerSeesWolf(s, target.roleId) ? 'Ma sói' : 'không phải Ma sói'}.`,
            },
          })
    }
    for (const memberId of s.night?.actions.piper ?? [])
      notices.push({
        memberId,
        kind: 'charmed',
        day: s.day,
        payload: { summary: 'Bạn đã bị Người thổi sáo mê hoặc.' },
      })
    if (s.day === 1) {
      const pack = s.players.filter((player) => isPack(s, player.roleId))
      for (const actor of pack.filter((player) => player.device)) {
        const names = pack.filter((player) => player.id !== actor.id).map((player) => player.name)
        knowledge.push({
          memberId: actor.id,
          kind: 'wolf_pack',
          day: 1,
          payload: {
            memberIds: pack.filter((player) => player.id !== actor.id).map((player) => player.id),
            summary: names.length ? `Đồng đội Sói: ${names.join(', ')}.` : 'Bạn là Sói duy nhất.',
          },
        })
      }
    }
  }
  const empty = (
    kind: RemotePhaseKind,
    durationSeconds: number | null = null,
  ): RemoteProjection => ({
    kind,
    step: null,
    durationSeconds,
    prompts: [],
    wolfMembers: [],
    requiredCount: 0,
    knowledge,
    notices,
  })

  if (s.status === 'ended') return empty('game_result')
  if (s.status === 'setup' || s.status === 'dealt') return empty('lobby')
  if (s.status === 'sent') return empty('role_confirmation')

  if (s.effects.length > 0) {
    const effect = s.effects[0]!
    const source = s.players.find((p) => p.id === effect.playerId)
    if (!source?.device) return { ...empty('effect_resolution'), step: effect.kind }
    const targets = s.players
      .filter((p) => p.alive && (effect.kind !== 'hunter' || p.id !== source.id))
      .map(publicTarget)
    return {
      kind: 'effect_resolution',
      step: effect.kind,
      durationSeconds: settings.nightActionSeconds,
      prompts: [
        {
          memberId: source.id,
          kind: effect.kind,
          payload: {
            title: effect.kind === 'hunter' ? 'Phát súng cuối' : 'Chọn Trưởng làng kế nhiệm',
            instructions:
              effect.kind === 'hunter'
                ? 'Chọn một người còn sống để bắn, hoặc bỏ lượt.'
                : 'Chọn một người còn sống kế nhiệm, hoặc bỏ lượt.',
            min: 0,
            max: 1,
            targets,
          },
        },
      ],
      wolfMembers: [],
      requiredCount: 1,
      knowledge,
      notices,
    }
  }

  if (s.phase === 'night') {
    const step = currentStep(s)
    if (!step) return empty('night_review')
    const info = stepInfo(s, step)
    const remoteRole = ['cupid', 'guard', 'wolf', 'whitewolf', 'witch', 'seer', 'piper'].includes(
      step,
    )
    const actors = remoteRole ? stepActors(s, step).filter((p) => p.device) : []
    // Phù thủy chỉ được chọn người khi còn bình độc.
    const pool =
      step !== 'witch'
        ? availableTargets(s, step)
        : s.witch.poison
          ? availableTargets(s, step, 'poison')
          : []
    const targets = pool.map(publicTarget)
    const wolfMembers = step === 'wolf' ? actors.map((p) => p.id) : []
    const victim = s.night?.actions.wolf
      ? s.players.find((p) => p.id === s.night!.actions.wolf)
      : undefined
    const payload: PromptPayload = {
      title: info.title.replace('Gọi ', ''),
      instructions:
        step === 'witch' && !s.witch.poison
          ? 'Bình độc đã dùng. Xác nhận để đi ngủ.'
          : info.hint || info.script,
      // Gần cuối ván có thể còn ít mục tiêu hơn số phải chọn (Người thổi sáo).
      min: Math.min(info.pick[0], targets.length),
      max: info.pick[1],
      targets,
      ...(step === 'witch'
        ? {
            wolfVictim: victim ? publicTarget(victim) : null,
            healAvailable: witchCanHeal(s),
            poisonAvailable: s.witch.poison,
          }
        : {}),
    }
    if (step === 'seer' && s.night?.actions.seer) {
      const target = s.players.find((player) => player.id === s.night!.actions.seer)
      const result = target
        ? `${target.name}: ${seerSeesWolf(s, target.roleId) ? 'Ma sói' : 'không phải Ma sói'}.`
        : 'Không đọc được kết quả.'
      const prompts = actors.map((actor) => ({
        memberId: actor.id,
        kind: 'seer_result',
        payload: {
          title: 'Kết quả soi',
          instructions: `${result} Kết quả đã được lưu vào Sổ riêng.`,
          min: 0,
          max: 0,
          targets: [],
        },
      }))
      return {
        kind: 'night_action',
        step,
        durationSeconds: settings.nightActionSeconds,
        prompts,
        wolfMembers: [],
        requiredCount: prompts.length,
        knowledge,
        notices,
      }
    }
    const prompts = actors.map((actor) => ({ memberId: actor.id, kind: step, payload }))
    return {
      kind: 'night_action',
      step,
      durationSeconds: settings.nightActionSeconds,
      prompts,
      wolfMembers,
      requiredCount: prompts.length,
      knowledge,
      notices,
    }
  }

  const dayStep = s.dayState?.step
  if (dayStep === 'announce') return empty('day_announcement')
  if (dayStep === 'discuss') return empty('day_discussion', settings.discussionSeconds)
  if (dayStep === 'vote') {
    if (s.dayState?.result) return empty('vote_result')
    const candidates = voteCandidates(s).map(publicTarget)
    const voters = eligibleVoters(s).filter((player) => player.device)
    return {
      ...empty('day_voting', settings.voteSeconds),
      prompts: voters.map((voter) => ({
        memberId: voter.id,
        kind: 'vote',
        payload: {
          title: 'Bỏ phiếu',
          instructions: 'Chọn một người để loại, hoặc để trống để bỏ phiếu trắng.',
          min: 0,
          max: 1,
          targets: candidates,
        },
      })),
      requiredCount: voters.length,
    }
  }
  return empty('vote_result')
}
