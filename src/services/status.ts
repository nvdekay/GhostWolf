/* Thông báo và trạng thái bảo trì do người vận hành đặt ở admin-hub. */
import { supabase } from '@/lib/supabase'

export interface AppStatus {
  maintenance: boolean
  notice: { id: string; text: string } | null
}

/** null khi không đọc được: trạng thái chỉ để hiển thị, không được cản việc chơi. */
export async function appStatus(): Promise<AppStatus | null> {
  const { data, error } = await supabase.rpc('app_status')
  return error ? null : (data as AppStatus)
}
