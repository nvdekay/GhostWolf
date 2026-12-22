import { toggleSound, useSoundOn } from '@/lib/sound'
import { Icon } from './Icon'

export function SoundToggle() {
  const on = useSoundOn()
  return (
    <button
      className="btn btn-ghost btn-ghost--muted btn-icon"
      onClick={toggleSound}
      aria-label={on ? 'Tắt âm thanh' : 'Bật âm thanh'}
    >
      <Icon name={on ? 'volume' : 'volumeOff'} />
    </button>
  )
}
