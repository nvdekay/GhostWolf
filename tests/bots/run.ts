/*
 * npm run bots            → 5 bot tự chơi trọn một ván từ xa, in diễn biến.
 * npm run bots -- MÃ [n]  → n bot vào phòng từ xa đang mở ở localhost và chơi cùng quản trò thật.
 * Chỉ chạy với Supabase local (tests/local-guard.ts).
 */
import { setTimeout as sleep } from 'node:timers/promises'
import { playerCommand } from '../integration/env.ts'
import { seeded } from './brain.ts'
import { answer, joinBot, openPrompt, ready, type RemoteBot } from './remotePlayer.ts'
import { RemoteTable } from './remoteTable.ts'

const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Giang', 'Hà', 'Khoa', 'Linh', 'Minh', 'Ngọc']
const [code, amount] = process.argv.slice(2)
const names = Array.from({ length: Math.min(30, Math.max(1, Number(amount) || 5)) }, (_, i) =>
  i < NAMES.length ? `Bot ${NAMES[i]}` : `Bot ${i + 1}`,
)
const seed = Number(process.env.BOT_SEED) || Date.now() % 1_000_000
const rng = seeded(seed)

async function selfPlay() {
  console.log(`Ván bot, seed ${seed} (BOT_SEED=${seed} để dùng lại lựa chọn này)`)
  const table = await RemoteTable.open(names)
  await table.start({ wolf: 1, seer: 1, witch: 1, hunter: 1, villager: 1 })
  let printed = 0
  for (;;) {
    const state = await table.state()
    for (const entry of state.log.slice(printed))
      console.log(`${entry.tag.padEnd(7)} ${entry.pub ? ' ' : '*'} ${entry.text}`)
    printed = state.log.length
    if (state.status === 'ended') {
      console.log(`\n${state.winner!.title}. ${state.winner!.reason}`)
      return
    }
    await table.step(rng)
  }
}

/** Một bot chơi cùng người thật: nhìn trạng thái của mình rồi phản ứng, có độ trễ như người. */
async function live(bot: RemoteBot) {
  for (;;) {
    await sleep(700 + rng(900))
    const room = await bot.db
      .from('rooms')
      .select('status,current_game_id')
      .eq('id', bot.roomId)
      .maybeSingle()
    if (room.error) continue
    if (!room.data || room.data.status === 'closed')
      return console.log(`${bot.name}: phòng đã đóng`)
    const gameId = room.data.current_game_id as string | null
    if (!gameId) continue
    const card = await bot.db
      .from('assignments')
      .select('viewed_at')
      .eq('game_id', gameId)
      .maybeSingle()
    if (card.data && !card.data.viewed_at) {
      await playerCommand(bot.db, {
        roomId: bot.roomId,
        gameId,
        command: { type: 'player.ackRole' },
      })
      console.log(`${bot.name}: đã xem vai`)
      continue
    }
    try {
      const prompt = await openPrompt(bot, gameId)
      if (!prompt) continue
      await answer(bot, gameId, prompt, rng)
      console.log(`${bot.name}: đã gửi lựa chọn`)
    } catch (e) {
      // Quản trò khóa lượt đúng lúc bot đang gửi: vòng sau đọc lại trạng thái mới.
      console.log(`${bot.name}: ${(e as Error).message}`)
    }
  }
}

if (code) {
  const bots: RemoteBot[] = []
  for (const name of names) {
    const bot = await joinBot(code.toUpperCase(), name)
    await ready(bot)
    bots.push(bot)
  }
  console.log(`${bots.length} bot đã vào phòng ${code.toUpperCase()} và sẵn sàng. Ctrl+C để dừng.`)
  await Promise.all(bots.map(live))
} else await selfPlay()
