import { expect, test, type Page } from './fixtures'
import {
  boardIdle,
  createRemoteRoom,
  curtainGone,
  dealAndSend,
  joinReadyAndLock,
  openDevice,
  revealRole,
} from './helpers'

// 5 bot, mỗi bot một trình duyệt, tự bấm trên giao diện thật cho tới khi có phe thắng.
const NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Giang']
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!
/** Đặt BOT_SHOTS=<thư mục> để lưu ảnh từng cảnh. */
const shot = (page: Page, name: string) =>
  process.env.BOT_SHOTS
    ? page.screenshot({ path: `${process.env.BOT_SHOTS}/${name}.png` })
    : Promise.resolve()

/** Bot trả lời hành động bí mật đang mở trên máy mình (nếu có). */
async function act(page: Page): Promise<string | null> {
  const card = page.getByRole('region', { name: 'Hành động bí mật' })
  if (!(await card.count()) || !(await card.getByText('Chưa gửi').count())) return null
  const title = (await card.getByRole('heading').textContent())!
  const heal = card.getByLabel('Dùng bình cứu')
  if ((await heal.count()) && Math.random() < 0.5) await heal.check()
  const targets = card.locator('.remote-prompt__targets button')
  const optional = title === 'Phù thủy'
  if ((await targets.count()) && (!optional || Math.random() < 0.5))
    await pick(await targets.all()).click()
  await card.getByRole('button', { name: /Xác nhận hành động|Gửi phiếu|Đã xem/ }).click()
  await expect(card.getByText(/Đã ghi nhận/)).toBeVisible()
  return title
}

test('5 bot chơi trọn ván trên 5 máy', async ({ browser }) => {
  test.setTimeout(300_000)
  const host = await openDevice(browser, 1280, 860)
  const players = await Promise.all(
    NAMES.map(async (name) => ({ name, page: await openDevice(browser) })),
  )
  const errors: string[] = []
  for (const page of [host, ...players.map((p) => p.page)])
    page.on('pageerror', (e) => errors.push(e.message))

  await joinReadyAndLock(host, await createRemoteRoom(host), players)
  for (const role of ['Phù thủy', 'Thợ săn']) {
    await host.getByRole('button', { name: 'Bớt một Dân làng' }).click()
    await host.getByRole('button', { name: `Thêm một ${role}` }).click()
  }
  await expect(host.getByText('Khớp 5/5 người')).toBeVisible()
  await dealAndSend(host)
  const roles = await Promise.all(players.map((p) => revealRole(p.page)))
  expect([...roles].sort()).toEqual(
    ['Dân làng', 'Ma sói', 'Phù thủy', 'Thợ săn', 'Tiên tri'].sort(),
  )
  await expect(host.getByText('5/5 người đã xem vai').first()).toBeVisible()
  await host.getByRole('button', { name: /Bắt đầu Đêm 1/ }).click()
  await expect(players[0]!.page.locator('.curtain')).toBeVisible()
  await shot(players[0]!.page, 'curtain-night')

  const trail: string[] = []
  const lock = host.getByRole('button', { name: 'Khóa lượt và áp dụng' })
  const result = host.getByRole('main').filter({ hasText: 'Vai của mọi người' })
  for (let turn = 0; !(await result.count()); turn++) {
    expect(turn, trail.join('\n')).toBeLessThan(120)
    await curtainGone(host)
    await boardIdle(host)
    const sub = await host.locator('.board-top').innerText()
    const publish = host.getByRole('button', { name: 'Công bố kết quả' })
    if (await publish.count()) {
      trail.push('công bố')
      await publish.click()
      await expect(result).toBeVisible()
      break
    }
    if (await lock.count()) {
      // Chờ tới khi đủ người gửi: prompt tới từng máy qua Realtime.
      await expect(async () => {
        for (const p of players) {
          const done = await act(p.page)
          if (done) trail.push(`${p.name}: ${done}`)
          if (done && turn < 12) await shot(p.page, `turn-${turn}-${done}`)
        }
        await expect(lock).toBeEnabled({ timeout: 500 })
      }, trail.join('\n')).toPass({ timeout: 20_000 })
      await lock.click()
    } else {
      const skip = host.getByRole('button', { name: 'Hôm nay không ai bị loại' })
      const eliminate = host.getByRole('button', { name: /^Loại / })
      if (await eliminate.count()) {
        const reason = host.getByLabel(/ghi lý do/)
        if (await reason.count()) await reason.fill('Bot quyết định')
        trail.push('loại theo phiếu')
        await eliminate.first().click()
        await host.getByRole('button', { name: 'Xác nhận loại' }).click()
        await expect(host.getByRole('alertdialog', { name: /^Loại / })).toHaveCount(0)
      } else if (await skip.count()) await skip.click()
      else {
        const next = host.locator('.panel-card__foot .btn-ink')
        trail.push((await next.textContent())!)
        await next.click()
      }
    }
    // Mỗi thao tác phải làm bàn đổi khác, nếu không là kẹt luồng.
    await expect
      .poll(
        async () =>
          (await result.count()) > 0 ||
          (await publish.count()) > 0 ||
          (await host.locator('.board-top').innerText()) !== sub ||
          !(await lock.isEnabled({ timeout: 300 }).catch(() => false)),
        { message: trail.join('\n') },
      )
      .toBe(true)
    if (turn < 14) await shot(players[1]!.page, `player-${turn}`)
    if (turn < 14) await shot(host, `host-${turn}`)
  }

  const title = await host.getByRole('heading', { level: 1 }).textContent()
  expect(title).toMatch(/chiến thắng|sống sót/)
  for (const p of players)
    await expect(p.page.getByRole('heading', { level: 1, name: title! })).toBeVisible()
  await shot(host, 'result-host')
  for (const [i, p] of players.entries()) await shot(p.page, `result-${i}`)
  expect(errors).toEqual([])
})
