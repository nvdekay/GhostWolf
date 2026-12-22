import { useEffect } from 'react'

/** Gọi `hide` khi người dùng rời màn hình: mất focus cửa sổ, chuyển tab/ẩn app, rời trang. */
export function useHideWhenAway(active: boolean, hide: () => void) {
  useEffect(() => {
    if (!active) return
    const onVis = () => document.visibilityState !== 'visible' && hide()
    window.addEventListener('blur', hide)
    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('blur', hide)
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [active, hide])
}
