import { useEffect, useState } from 'react'

/** Khóa lượt từ xa. `think`: lượt chỉ có bot, mở nút sau vài giây ngẫu nhiên như người thật nghĩ. */
export function LockButton({
  think,
  disabled,
  onLock,
}: {
  think: boolean
  disabled: boolean
  onLock: () => void
}) {
  const [thought, setThought] = useState(false)
  useEffect(() => {
    if (!think) return
    const id = setTimeout(() => setThought(true), 4000 + Math.random() * 5000)
    return () => clearTimeout(id)
  }, [think])
  const waiting = think && !thought

  return (
    <button className="btn btn-ink" disabled={disabled || waiting} onClick={onLock}>
      {waiting ? 'Bot đang chọn…' : 'Khóa lượt và áp dụng'}
    </button>
  )
}
