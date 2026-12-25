/* Góp ý và báo lỗi gửi tới người vận hành (xem ở admin-hub). */
import { supabase } from '@/lib/supabase'
import { fromPostgrest } from './errors'

export type FeedbackKind = 'bug' | 'idea' | 'other'

export async function sendFeedback(kind: FeedbackKind, body: string, roomId?: string) {
  const { error } = await supabase.rpc('submit_feedback', {
    p_kind: kind,
    p_body: body,
    p_room: roomId ?? null,
    p_client: navigator.userAgent,
  })
  if (error) throw fromPostgrest(error)
}
