const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * Chặn test chạy vào backend/site không phải máy local (ví dụ Supabase hosted) để không ghi
 * user/phòng/ván giả vào DB thật. Cố ý chạy remote: đặt ALLOW_REMOTE_TESTS=1.
 */
export function assertLocal(label: string, raw: string | undefined): void {
  if (!raw || process.env.ALLOW_REMOTE_TESTS === '1') return
  let host: string
  try {
    host = new URL(raw).hostname
  } catch {
    throw new Error(`${label} không phải URL hợp lệ: ${raw}`)
  }
  if (!LOOPBACK.has(host))
    throw new Error(
      `${label}=${raw} không phải máy local. Test chỉ chạy với Supabase local để tránh ghi dữ liệu test vào DB thật. ` +
        'Nếu cố ý chạy remote, đặt ALLOW_REMOTE_TESTS=1.',
    )
}
