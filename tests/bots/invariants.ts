/* Điều luôn phải đúng sau MỌI lệnh. Viết độc lập với engine để không lặp lại lỗi của nó. */
import {
  ROLES,
  publicView,
  type GameState,
  type Player,
} from '../../supabase/functions/_shared/engine/index.ts'

const teamOf = (s: GameState, p: Player) =>
  [...ROLES, ...s.customRoles].find((r) => r.id === p.roleId)!.team
const inPack = (s: GameState, p: Player) => p.roleId === 'whitewolf' || teamOf(s, p) === 'wolf'

/** Phe thắng theo docs/ruleset.md, viết lại từ tài liệu (không import win.ts). */
export function expectedWinner(s: GameState): string | null {
  const alive = s.players.filter((p) => p.alive)
  if (!alive.length) return 'none'
  if (s.tannerVoted) return 'tanner'
  if (alive.length === 2 && alive.every((p) => p.lover)) {
    const white = alive.some((p) => p.roleId === 'whitewolf')
    if (white || teamOf(s, alive[0]!) !== teamOf(s, alive[1]!)) return 'lovers'
  }
  if (alive.length === 1 && alive[0]!.roleId === 'whitewolf') return 'whitewolf'
  const piper = alive.find((p) => p.roleId === 'piper')
  if (piper && alive.every((p) => p === piper || p.charmed)) return 'piper'
  if (!piper && !alive.some((p) => inPack(s, p))) return 'village'
  const wolves = alive.filter((p) => teamOf(s, p) === 'wolf').length
  if (wolves && wolves >= alive.length - wolves && !piper)
    if (!alive.some((p) => p.roleId === 'whitewolf')) return 'wolf'
  return null
}

/**
 * Trả về danh sách vi phạm (rỗng = đúng luật). `edited`: ván từng có hồi sinh;
 * `revived`: lệnh vừa rồi là hồi sinh nên chưa xét thắng.
 */
export function violations(s: GameState, edited = false, revived = false): string[] {
  const bad: string[] = []
  const check = (ok: unknown, text: string) => ok || bad.push(text)
  const byId = new Map(s.players.map((p) => [p.id, p]))
  const names = (xs: string[]) => xs.map((id) => byId.get(id)?.name).join(',')

  for (const p of s.players) {
    check(p.alive === (p.death === null), `${p.name}: alive và death lệch nhau`)
    const mayShow = !p.alive || p.triggered.idiot
    check(!p.revealed || mayShow, `${p.name}: còn sống mà vai đã công khai`)
    check(p.canVote || p.triggered.idiot, `${p.name}: mất quyền bầu vô cớ`)
    if (p.death && p.lover && !edited) {
      const partner = s.players.find((x) => x.lover && x.id !== p.id)
      check(partner && !partner.alive, `${p.name}: Cặp đôi chỉ chết một người`)
    }
  }
  check(s.players.filter((p) => p.chief && p.alive).length <= 1, 'Nhiều hơn một Trưởng làng')
  check([0, 2].includes(s.players.filter((p) => p.lover).length), 'Cặp đôi không đủ hai người')
  for (const e of s.effects)
    check(!byId.get(e.playerId)!.alive, `Hiệu ứng ${e.kind} của người sống`)

  const day = s.dayState
  check((s.phase === 'day') === !!day, 'phase và dayState lệch nhau')
  if (s.status === 'playing') check((s.phase === 'night') === !!s.night, 'phase và night lệch nhau')
  if (day?.result) {
    const dead = Object.keys(day.result.tally).filter((id) => !byId.get(id)?.alive)
    check(!dead.length, `Kết quả phiếu còn người đã chết: ${names(dead)}`)
  }
  if (day?.voteOnly) {
    const dead = day.voteOnly.filter((id) => !byId.get(id)?.alive)
    check(!dead.length, `Bầu lại còn người đã chết: ${names(dead)}`)
  }

  if (s.winner && !s.winner.manual)
    check(
      s.winner.team === expectedWinner(s),
      `Thắng ${s.winner.team}, luật là ${expectedWinner(s)}`,
    )
  if (!revived && !s.winner && !s.effects.length && s.phase === 'day' && s.status === 'playing')
    check(expectedWinner(s) === null, `Chưa chốt thắng dù luật là ${expectedWinner(s)}`)

  // Dữ liệu ai cũng đọc được: không lộ vai, hành động đêm hay nhật ký riêng.
  const pub = publicView(s)
  if (s.status !== 'ended') {
    check(!pub.result, 'Công khai kết quả trước khi kết thúc')
    for (const p of pub.players) check(!p.role || byId.get(p.id)!.revealed, `Lộ vai của ${p.name}`)
    check(
      pub.log.every((e) => e.pub),
      'Lộ nhật ký riêng',
    )
    const allowed = 'id,name,seat,device,alive,chief,canVote,role'.split(',')
    for (const p of pub.players)
      check(
        Object.keys(p).every((k) => allowed.includes(k)),
        'Trường lạ trong dữ liệu công khai',
      )
  }
  return bad
}
