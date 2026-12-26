/* Trạng thái do người vận hành đặt: thông báo, bảo trì, công tắc quản trò tự động. */
import { useSyncExternalStore } from 'react'
import { supabase } from '@/lib/supabase'

export interface AppStatus {
  maintenance: boolean
  autoHost: boolean
  notice: { id: string; text: string } | null
}

const AUTO_KEY = 'gw.autoHost'
const listeners = new Set<() => void>()
let status: AppStatus | null = null
// Nhớ lần trước để nút không nhảy ra muộn mỗi khi mở trang.
let autoHost = (() => {
  try {
    return localStorage.getItem(AUTO_KEY) === '1'
  } catch {
    return false
  }
})()

/** Không đọc được thì giữ bản cũ: trạng thái chỉ để hiển thị, không được cản việc chơi. */
export async function loadAppStatus() {
  const { data, error } = await supabase.rpc('app_status')
  if (error) return
  status = data as AppStatus
  autoHost = !!status.autoHost
  try {
    localStorage.setItem(AUTO_KEY, autoHost ? '1' : '0')
  } catch {
    // như trên
  }
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useAppStatus = () => useSyncExternalStore(subscribe, () => status)
export const useAutoHost = () => useSyncExternalStore(subscribe, () => autoHost)
