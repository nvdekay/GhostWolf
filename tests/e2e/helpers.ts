import { expect, type Browser, type Page } from '@playwright/test'
import { hostClient } from '../integration/env.ts'

/** Chờ trình duyệt vẽ xong (sau khi đổi kích thước, mở dialog…) thay cho sleep cố định. */
export const nextFrame = (page: Page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

/** Chờ màn chuyển cảnh ngày/đêm biến mất. */
export const curtainGone = (page: Page) =>
  expect(page.locator('.curtain')).toHaveCount(0, { timeout: 10_000 })

/** Bàn quản trò đã xử lý xong lệnh trước: nút Hoàn tác chỉ tắt khi đang bận (độ trễ mạng thật). */
export const boardIdle = (page: Page) =>
  expect(page.getByRole('button', { name: 'Hoàn tác thao tác vừa rồi' })).toBeEnabled({
    timeout: 15_000,
  })

/** Mở một thiết bị độc lập (context riêng = người chơi khác). */
export const openDevice = async (browser: Browser, width = 390, height = 844) =>
  (await browser.newContext({ viewport: { width, height } })).newPage()

/** Mở trang bằng tài khoản quản trò đã có Google (không đi qua trang Google thật). */
export async function signInHost(page: Page) {
  const { db } = await hostClient()
  const { data, error } = await db.auth.refreshSession()
  if (error) throw error
  await page.context().addInitScript((session) => {
    if (localStorage.getItem('e2e.host')) return
    localStorage.setItem('e2e.host', '1')
    localStorage.setItem('gw.auth', session)
  }, JSON.stringify(data.session))
}

/** Tạo phòng chơi từ xa trên máy quản trò, trả về mã phòng. */
export async function createRemoteRoom(host: Page): Promise<string> {
  await signInHost(host)
  await host.goto('/')
  await host.getByRole('button', { name: 'Tạo ván mới' }).click()
  await host.getByRole('button', { name: /Quản trò/ }).click()
  await host.getByRole('radio', { name: /Chơi từ xa/ }).check()
  await host.getByRole('button', { name: /Tạo phòng và lấy mã/ }).click()
  const label = await host.getByRole('img', { name: /Mã phòng/ }).getAttribute('aria-label')
  return label!.replace('Mã phòng', '').replace(/\s/g, '')
}

export async function joinRoom(page: Page, code: string, name: string) {
  await page.goto(`/?join=${code}`)
  await page.getByLabel('Tên của bạn').fill(name)
  await page.getByRole('button', { name: 'Vào phòng' }).click()
}

/** Mọi người vào phòng và sẵn sàng, rồi quản trò chốt phòng. */
export async function joinReadyAndLock(
  host: Page,
  code: string,
  players: { page: Page; name: string }[],
) {
  for (const { page, name } of players) {
    await joinRoom(page, code, name)
    await page.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  }
  const n = players.length
  await expect(host.getByText('Đã sẵn sàng')).toHaveCount(n)
  await host.getByRole('button', { name: `Chốt phòng · ${n} người` }).click()
}

/** Từ màn chọn bộ vai: chia ngẫu nhiên rồi gửi vai. */
export async function dealAndSend(host: Page) {
  await host.getByRole('button', { name: /Tiếp tục: chia vai/ }).click()
  await host.getByRole('button', { name: /Chia vai ngẫu nhiên/ }).click()
  await host.getByRole('button', { name: /Gửi vai cho người chơi/ }).click()
}

/** Người chơi lật thẻ, xác nhận đã nhớ; trả về tên vai. */
export async function revealRole(page: Page): Promise<string | null> {
  await page.getByRole('button', { name: /Chạm để lật thẻ/ }).click()
  const role = await page.locator('.flip__name').textContent()
  await page.getByRole('button', { name: /Tôi đã nhớ vai/ }).click()
  return role
}
