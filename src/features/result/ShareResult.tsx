import { useState } from 'react'
import type { PublicState } from '@engine'
import { useFeedback } from '@/app/feedback'
import { Icon } from '@/components/Icon'
import { Sheet } from '@/components/overlay'
import { drawShareCard, shareCopy } from './shareCard'

interface Card {
  /** data: vì CSP không cho ảnh blob:. */
  src: string
  file: File
}

/** Nút tạo ảnh kết quả để đăng hoặc gửi cho bạn bè. */
export function ShareResult({ pub, me }: { pub: PublicState; me?: string }) {
  const fb = useFeedback()
  const [busy, setBusy] = useState(false)
  const [card, setCard] = useState<Card | null>(null)
  const copy = shareCopy(pub, me)
  if (!copy) return null

  const open = async () => {
    setBusy(true)
    try {
      const canvas = await drawShareCard(copy, location.host)
      const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'))
      if (!blob) throw new Error('Trình duyệt không tạo được ảnh.')
      setCard({
        src: canvas.toDataURL('image/png'),
        file: new File([blob], 'ghostwolf.png', { type: 'image/png' }),
      })
    } catch (e) {
      fb.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button className="btn btn-ink btn-lg" disabled={busy} onClick={() => void open()}>
        <Icon name="sparkles" />
        Khoe kết quả
      </button>
      {card && (
        <Sheet label="Khoe kết quả" onClose={() => setCard(null)}>
          <ShareSheet card={card} copy={`${copy.kicker} ${copy.title}`} />
        </Sheet>
      )}
    </>
  )
}

function ShareSheet({ card, copy }: { card: Card; copy: string }) {
  const fb = useFeedback()
  const canShare = !!navigator.canShare?.({ files: [card.file] })

  // Ảnh đã vẽ xong từ trước nên share() chạy ngay trong cú chạm, Safari bắt buộc như vậy.
  const share = async () => {
    try {
      await navigator.share({
        files: [card.file],
        text: `${copy}. Chơi Ma Sói bằng link, không cần tải app: ${location.origin}`,
      })
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError')
        fb.error(new Error('Không mở được bảng chia sẻ. Tải ảnh rồi đăng thủ công.'))
    }
  }

  return (
    <div className="share-sheet">
      <h2>Khoe kết quả</h2>
      <img src={card.src} alt={copy} width={1080} height={1350} />
      <p className="muted">Ảnh không có tên người chơi khác. Có thể nhấn giữ ảnh để lưu.</p>
      <div className="share-sheet__actions">
        {canShare && (
          <button className="btn btn-ink btn-lg" onClick={() => void share()}>
            <Icon name="link" />
            Chia sẻ
          </button>
        )}
        <a className="btn btn-secondary btn-lg" href={card.src} download={card.file.name}>
          <Icon name="down" />
          Tải ảnh
        </a>
      </div>
    </div>
  )
}
