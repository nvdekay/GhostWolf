/* Vẽ ảnh khoe kết quả ngay trên máy; không gửi gì lên máy chủ. */
import type { PublicState } from '@engine'
import { WOLF_EYES, WOLF_HEAD } from '@/components/wolfHead'

/** Khổ 4:5, vừa bài đăng và tin của Facebook, Instagram, Zalo. */
const WIDTH = 1080
const HEIGHT = 1350
const CENTER = WIDTH / 2

const HEADING = "'Xanh Mono'"
const BODY = "'Noticia Text'"

export interface ShareCopy {
  kicker: string
  title: string
  detail: string
  meta: string
}

/** Chữ trên ảnh. Không có tên người chơi khác: họ chưa đồng ý bị đăng lên mạng. */
export function shareCopy(pub: PublicState, me?: string): ShareCopy | null {
  const result = pub.result
  if (!result) return null
  const meta = `${pub.players.length} người chơi · ${pub.day} đêm`
  const role = pub.players.find((p) => p.id === me)?.role?.name
  if (!me || !role) return { kicker: 'Đêm nay trong làng', title: result.title, detail: '', meta }
  return {
    kicker: 'Đêm nay tôi là',
    title: role,
    detail: result.winners.includes(me) ? 'và phe tôi đã thắng' : 'và phe tôi đã thua',
    meta,
  }
}

/** Một dòng nếu chữ còn đủ lớn; không thì ngắt dòng theo từ và giảm cỡ tới khi vừa hai dòng. */
function fitLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const fits = (line: string) => ctx.measureText(line).width <= maxWidth
  const setSize = (size: number) => (ctx.font = `400 ${size}px ${HEADING}`)
  for (let size = 150; size >= 96; size -= 6) {
    setSize(size)
    if (fits(text)) return { lines: [text], size }
  }
  for (let size = 108; ; size -= 6) {
    setSize(size)
    const lines: string[] = []
    for (const word of text.split(' ')) {
      const joined = `${lines.at(-1) ?? ''} ${word}`.trim()
      if (lines.length && fits(joined)) lines[lines.length - 1] = joined
      else lines.push(word)
    }
    if ((lines.length <= 2 && lines.every(fits)) || size <= 36) return { lines, size }
  }
}

export async function drawShareCard(copy: ShareCopy, site: string): Promise<HTMLCanvasElement> {
  const allText = Object.values(copy).join(' ') + site
  await Promise.all([
    document.fonts.load(`400 100px ${HEADING}`, allText),
    document.fonts.load(`400 40px ${BODY}`, `${allText} Chơi Ma Sói bằng link, không cần tải app`),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Trình duyệt không tạo được ảnh.')

  ctx.fillStyle = '#17110c'
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const glow = ctx.createRadialGradient(CENTER, 390, 60, CENTER, 390, 760)
  glow.addColorStop(0, 'rgba(255, 170, 80, 0.34)')
  glow.addColorStop(1, 'rgba(255, 170, 80, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.strokeStyle = 'rgba(217, 176, 106, 0.55)'
  ctx.lineWidth = 2
  ctx.strokeRect(44, 44, WIDTH - 88, HEIGHT - 88)

  // Đầu sói in bóng trên mặt trăng.
  ctx.fillStyle = '#e3bd7a'
  ctx.beginPath()
  ctx.arc(CENTER, 360, 200, 0, Math.PI * 2)
  ctx.fill()
  ctx.save()
  ctx.translate(CENTER - 144, 232)
  ctx.scale(4.5, 4.5)
  ctx.fillStyle = '#17110c'
  ctx.fill(new Path2D(WOLF_HEAD))
  ctx.fillStyle = '#e3bd7a'
  ctx.fill(new Path2D(WOLF_EYES))
  ctx.restore()

  ctx.textAlign = 'center'
  const write = (text: string, y: number, font: string, color: string) => {
    ctx.font = font
    ctx.fillStyle = color
    ctx.fillText(text, CENTER, y)
  }
  write(copy.kicker, 670, `400 44px ${BODY}`, '#cdb58a')
  const { lines, size } = fitLines(ctx, copy.title, WIDTH - 180)
  const lineHeight = size * 1.12
  const top = 865 - ((lines.length - 1) * lineHeight) / 2
  lines.forEach((line, i) =>
    write(line, top + i * lineHeight, `400 ${size}px ${HEADING}`, '#f1e6cc'),
  )
  write(copy.detail, 1010, `400 48px ${BODY}`, '#e3bd7a')
  write(copy.meta, 1085, `400 36px ${BODY}`, '#a8916a')

  ctx.fillStyle = 'rgba(217, 176, 106, 0.4)'
  ctx.fillRect(CENTER - 120, 1140, 240, 2)
  write(site, 1212, `400 46px ${HEADING}`, '#f1e6cc')
  write('Chơi Ma Sói bằng link, không cần tải app', 1262, `400 32px ${BODY}`, '#a8916a')
  return canvas
}
