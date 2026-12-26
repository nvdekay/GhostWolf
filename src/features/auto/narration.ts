/*
 * Lời dẫn của quản trò tự động. Chỉ dùng dữ liệu công khai và prompt của chính người đang xem;
 * không bao giờ nói vai nào đang được gọi.
 */
import type { PublicState } from '@engine'

export interface NarrationInput {
  pub: PublicState
  phase: string | null
  /** Prompt đang mở của chính người xem. */
  prompt: { kind: string; min: number; max: number } | null
  submitted: boolean
  alive: boolean
  solo: boolean
}

function dawn(pub: PublicState): string {
  const names = pub.announcements.map((p) => p.name)
  return names.length
    ? `Trời sáng. ${names.join(' và ')} đã bị loại.`
    : 'Trời sáng. Đêm qua không ai bị loại.'
}

export function narrate({ pub, phase, prompt, submitted, alive, solo }: NarrationInput): string {
  const news = pub.log.at(-1)?.text ?? ''
  switch (phase) {
    case 'night_action':
      if (!alive) return 'Bạn đã bị loại. Đêm vẫn tiếp tục.'
      if (!prompt) return 'Cả làng đang ngủ. Tới lượt thì bạn sẽ được gọi.'
      if (submitted) return 'Đã ghi nhận. Chờ đêm trôi qua…'
      if (prompt.kind === 'seer_result') return 'Đây là điều bạn nhìn thấy đêm nay.'
      if (prompt.kind === 'witch') return 'Bạn được gọi. Dùng bình hay để dành?'
      return `Bạn được gọi. Chọn ${prompt.max > 1 ? `${prompt.max} người` : 'một người'}.`
    case 'effect_resolution':
      if (!prompt) return 'Khoan đã, có người còn một việc phải làm.'
      return submitted ? 'Đã ghi nhận.' : 'Trước khi đi, bạn còn một lựa chọn.'
    case 'day_announcement':
      return dawn(pub)
    case 'day_discussion':
      if (!alive) return `${dawn(pub)} Bạn chỉ được theo dõi.`
      return solo
        ? `${dawn(pub)} Đọc lại tin rồi vào bỏ phiếu.`
        : `${dawn(pub)} Cả làng cùng bàn xem ai là Sói.`
    case 'day_voting':
      if (news.startsWith('Hòa phiếu')) return news
      if (!alive) return 'Cả làng đang bỏ phiếu.'
      if (!prompt) return 'Bạn không còn quyền bỏ phiếu.'
      return submitted ? 'Đã ghi phiếu của bạn.' : 'Tới giờ bỏ phiếu. Bạn muốn loại ai?'
    case 'vote_result':
      return pub.voteResult ? 'Đã đếm phiếu xong.' : news
    default:
      return ''
  }
}
