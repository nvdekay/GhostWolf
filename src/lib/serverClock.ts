/* Giờ server: hạn chót do server đặt, nên máy lệch giờ vẫn phải đếm ngược đúng. */
let offset = 0

export function noteServerTime(serverMs: number) {
  offset = serverMs - Date.now()
}

export const serverNow = () => Date.now() + offset
