import { useCallback, useState } from 'react'
import { Icon } from '@/components/Icon'
import type { RoleView } from '@/features/roles/roles'
import { useHideWhenAway } from '@/lib/useHideWhenAway'

/** Nhấn giữ để xem vai: thả tay, hủy, rời cửa sổ hoặc chuyển tab là ẩn ngay. Bàn phím: giữ Space/Enter. */
export function HoldToReveal({ role }: { role: RoleView }) {
  const [hold, setHold] = useState(false)
  useHideWhenAway(
    hold,
    useCallback(() => setHold(false), []),
  )
  const on = () => setHold(true)
  const off = () => setHold(false)
  return (
    <button
      className="hold"
      onPointerDown={on}
      onPointerUp={off}
      onPointerLeave={off}
      onPointerCancel={off}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault()
          on()
        }
      }}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && off()}
      onBlur={off}
      aria-label="Nhấn giữ để xem vai, thả ra để ẩn"
    >
      {hold ? (
        <span className="hold__content" data-team={role.team} aria-live="polite">
          <span className="team-ink">
            <Icon name={role.icon} size={44} />
          </span>
          <span className="hold__text">
            <span className="hold__role">{role.name}</span>
            <span className="team-ink">{role.teamLabel}</span>
          </span>
        </span>
      ) : (
        <span className="hold__content">
          <span className="gold-text">
            <Icon name="lock" />
          </span>
          <span className="hold__text">
            <span className="hold__title">Nhấn giữ để xem vai</span>
            <span className="muted hold__sub">Thả tay là vai ẩn ngay</span>
          </span>
        </span>
      )}
    </button>
  )
}
