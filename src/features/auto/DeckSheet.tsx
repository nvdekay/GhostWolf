import { maxRoleCount, ROLES, type Counts } from '@engine'
import { Icon } from '@/components/Icon'
import { Sheet } from '@/components/overlay'
import { deckFor, withoutVillagers } from './deck'
import './auto.css'

export function DeckSheet({
  custom,
  players,
  onChange,
  onClose,
}: {
  custom: Counts | null
  players: number
  onChange: (counts: Counts | null) => void
  onClose: () => void
}) {
  const { counts, problem } = deckFor(custom, players)
  const change = (id: string, delta: number) => {
    const next = withoutVillagers(counts)
    next[id] = Math.min(maxRoleCount(id), Math.max(0, (next[id] ?? 0) + delta))
    onChange(next)
  }
  return (
    <Sheet onClose={onClose} label="Bộ vai">
      <div className="practice">
        <div>
          <div className="eyebrow">{players} người chơi</div>
          <h2 className="sheet__title">Bộ vai</h2>
          <p className="muted">Dân làng tự lấp cho đủ số người.</p>
        </div>
        <ul className="role-deck">
          {ROLES.map((role) => {
            const count = counts[role.id] ?? 0
            return (
              <li key={role.id}>
                <Icon name={role.icon} size={20} />
                <span className="role-deck__name">{role.name}</span>
                {role.id !== 'villager' && (
                  <button
                    className="btn btn-secondary btn-icon"
                    aria-label={`Bớt ${role.name}`}
                    disabled={count === 0}
                    onClick={() => change(role.id, -1)}
                  >
                    −
                  </button>
                )}
                <span className="role-deck__count tabular" aria-label={`${role.name}: ${count}`}>
                  {count}
                </span>
                {role.id !== 'villager' && (
                  <button
                    className="btn btn-secondary btn-icon"
                    aria-label={`Thêm ${role.name}`}
                    disabled={count >= maxRoleCount(role.id)}
                    onClick={() => change(role.id, 1)}
                  >
                    <Icon name="plus" />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
        {problem && (
          <p className="join__err" role="alert">
            <Icon name="alert" size={15} />
            {problem}
          </p>
        )}
        <div className="role-deck__actions">
          <button className="btn btn-secondary" onClick={() => onChange(null)} disabled={!custom}>
            Dùng gợi ý
          </button>
          <button className="btn btn-ink" onClick={onClose} disabled={!!problem}>
            Xong
          </button>
        </div>
      </div>
    </Sheet>
  )
}
