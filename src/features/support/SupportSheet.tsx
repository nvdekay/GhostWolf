import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { Sheet } from '@/components/overlay'
import { toAppError } from '@/services/errors'
import { sendFeedback, type FeedbackKind } from '@/services/support'
import './support.css'

const KINDS: [FeedbackKind, string][] = [
  ['bug', 'Báo lỗi'],
  ['idea', 'Ý tưởng'],
  ['other', 'Khác'],
]

/** Nội dung trong Sheet; `roomId` để người vận hành tìm đúng phòng. */
export function SupportForm({ roomId, onDone }: { roomId?: string; onDone: () => void }) {
  const fb = useFeedback()
  const [kind, setKind] = useState<FeedbackKind>('bug')
  const [body, setBody] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setBusy(true)
    setError('')
    try {
      await sendFeedback(kind, body, roomId)
      fb.toast('Đã gửi. Cảm ơn bạn!')
      onDone()
    } catch (e) {
      setError(toAppError(e).message)
      setBusy(false)
    }
  }

  return (
    <form
      className="support"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      <h2 className="sheet__title">Góp ý, báo lỗi</h2>
      <div className="chips" role="group" aria-label="Loại góp ý">
        {KINDS.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className="chip"
            aria-pressed={kind === value}
            onClick={() => setKind(value)}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>Nội dung</span>
        <textarea
          className="input"
          value={body}
          maxLength={1000}
          rows={5}
          placeholder={kind === 'bug' ? 'Bạn đang làm gì thì gặp lỗi? Màn hình hiện gì?' : ''}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <p className="muted support__note">
        {roomId
          ? 'Gửi kèm mã phòng và loại trình duyệt, không kèm vai của bạn.'
          : 'Gửi kèm loại trình duyệt. Nếu lỗi xảy ra trong phòng, hãy ghi thêm mã phòng.'}
      </p>
      {error && (
        <p className="support__err" role="alert">
          <Icon name="alert" size={15} />
          {error}
        </p>
      )}
      <button className="btn btn-ink btn-lg btn-block" disabled={busy || !body.trim()}>
        {busy ? 'Đang gửi…' : 'Gửi'}
      </button>
    </form>
  )
}

export function SupportButton({
  roomId,
  className = 'link-btn',
}: {
  roomId?: string
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        Góp ý, báo lỗi
      </button>
      {open &&
        createPortal(
          <Sheet onClose={close} label="Góp ý, báo lỗi">
            <SupportForm roomId={roomId} onDone={close} />
          </Sheet>,
          document.getElementById('app-root')!,
        )}
    </>
  )
}
