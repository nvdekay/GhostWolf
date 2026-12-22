import type { ReactNode } from 'react'
import { Icon, type IconName } from '@/components/Icon'
import { EmptyState, GmBadge, TeamBadge } from '@/components/ui'
import type { RoleView } from './roles'
import type { useRoleBrowser } from './useRoleBrowser'

/* Phần dùng chung giữa thư viện vai và màn chọn bộ vai. */

type Browser = ReturnType<typeof useRoleBrowser>

export function RoleSearch({ browser, placeholder }: { browser: Browser; placeholder: string }) {
  return (
    <div className="search">
      <Icon name="search" />
      <input
        className="input"
        type="search"
        aria-label="Tìm vai"
        value={browser.query}
        onChange={(e) => browser.setQuery(e.target.value)}
        placeholder={placeholder}
      />
    </div>
  )
}

/** Chỉ hiện khi không có vai nào khớp. */
export function NoRoleResults({
  browser,
  icon,
  onCreate,
  children,
}: {
  browser: Browser
  icon?: IconName
  onCreate: () => void
  children?: ReactNode
}) {
  if (browser.results.length > 0) return null
  return (
    <EmptyState icon={icon} title={`Không tìm thấy vai “${browser.query}”`}>
      {children}
      <div className="empty__actions">
        <button className="btn btn-secondary" onClick={browser.clearQuery}>
          Xóa tìm kiếm
        </button>
        <button className="btn btn-ink" onClick={onCreate}>
          <Icon name="plus" />
          Tạo vai tùy chỉnh
        </button>
      </div>
    </EmptyState>
  )
}

export function RoleBadges({ view }: { view: RoleView }) {
  return (
    <span className="badges">
      <TeamBadge view={view} />
      {view.gm && <GmBadge />}
      {view.custom && <span className="custom-badge">Tùy chỉnh</span>}
    </span>
  )
}
