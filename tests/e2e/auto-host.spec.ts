/* Quản trò tự động: chơi một mình, phòng nhóm, tải lại trang và mất mạng giữa ván. */
import { expect, test, type Page } from './fixtures'
import { joinRoom, openDevice, revealRole, signInHost } from './helpers'
import { serviceClient } from '../integration/env.ts'

test.beforeAll(async () => {
  await serviceClient().from('app_status').update({ auto_host_enabled: true }).eq('id', true)
})

const result = (page: Page) => page.getByRole('heading', { name: 'Vai của mọi người' })

/** Làm việc đang chờ trên màn hình (nếu có). Trả về false khi chưa có gì để làm. */
async function act(page: Page): Promise<boolean> {
  const quick = { timeout: 1_000 }
  const click = (name: RegExp) =>
    page
      .getByRole('button', { name })
      .click(quick)
      .then(
        () => true,
        () => false,
      )
  const enabled = async (name: RegExp) => {
    const button = page.getByRole('button', { name })
    return (await button.count()) === 1 && (await button.isEnabled(quick).catch(() => false))
  }
  if (await enabled(/^(Vào bỏ phiếu|Sẵn sàng bỏ phiếu|Tiếp tục$)/))
    return click(/^(Vào bỏ phiếu|Sẵn sàng bỏ phiếu|Tiếp tục$)/)
  const card = page.getByRole('region', { name: 'Hành động bí mật' })
  if (!(await card.count()) || !(await card.getByText(/^Chưa gửi|^Hết giờ/).count())) return false
  const send = /^(Gửi phiếu|Xác nhận hành động|Đã xem, đi ngủ)$/
  const targets = card.locator('.remote-prompt__targets button[aria-pressed="false"]')
  for (let i = 0; i < 3 && !(await enabled(send)); i++)
    await targets
      .first()
      .click(quick)
      .catch(() => {})
  return click(send)
}

/** Mọi máy chơi tới khi có kết quả. Không ai được phải chờ quá `maxIdle` mà không có gì đổi. */
async function playOut(pages: Page[], minutes = 4) {
  const until = Date.now() + minutes * 60_000
  while (!(await result(pages[0]!).isVisible())) {
    expect(Date.now(), 'ván không kết thúc').toBeLessThan(until)
    const did = await Promise.all(pages.map(act))
    if (!did.some(Boolean)) await pages[0]!.waitForTimeout(200)
  }
}

test('chơi một mình: hai lần chạm vào ván, tải lại giữa chừng, tới kết quả rồi chơi lại', async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const page = await openDevice(browser)
  await page.goto('/')
  await page.getByRole('button', { name: 'Chơi ngay với bot' }).click()
  const sheet = page.getByRole('dialog', { name: 'Chơi ngay với bot' })
  await sheet.getByRole('button', { name: 'Bắt đầu' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Nhập tên')
  await sheet.getByLabel('Tên của bạn').fill('Lan')
  await sheet.getByRole('radio', { name: /6 người/ }).check()
  await sheet.getByRole('button', { name: 'Bắt đầu' }).click()
  await revealRole(page)
  await expect(page.locator('.narrator')).toBeVisible()
  // Không có đồng hồ, không có chat, không nhắc tới người quản trò.
  await expect(page.locator('.remote-game__deadline')).toHaveCount(0)
  await expect(page.getByLabel('Tin nhắn')).toHaveCount(0)

  const day = page.getByRole('heading', { name: 'Thảo luận ban ngày' })
  while (!(await day.or(result(page)).isVisible()))
    if (!(await act(page))) await page.waitForTimeout(200)
  await page.reload()
  await playOut([page])

  await page.getByRole('button', { name: 'Chơi ván nữa' }).click()
  await expect(page.getByRole('button', { name: /Chạm để lật thẻ/ })).toBeVisible()

  // Rời ván về trang chủ; lần sau khỏi gõ lại tên.
  await revealRole(page)
  await page.getByRole('button', { name: 'Rời phòng' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Rời phòng' }).click()
  await page.getByRole('button', { name: 'Chơi ngay với bot' }).click()
  await expect(page.getByLabel('Tên của bạn')).toHaveValue('Lan')
})

test('phòng nhóm: chủ phòng cũng chơi, bot lấp chỗ, không ai phải bấm chuyển bước', async ({
  browser,
}) => {
  test.setTimeout(400_000)
  const owner = await openDevice(browser, 1280, 860)
  const guest = await openDevice(browser)
  await signInHost(owner)
  await owner.goto('/')
  await owner.getByRole('button', { name: 'Tạo ván mới' }).click()
  await owner.getByRole('button', { name: /Không cần quản trò/ }).click()
  await owner.getByLabel('Tên của bạn').fill('An')
  await owner.getByRole('radio', { name: /Nhanh/ }).check()
  await owner.getByRole('button', { name: 'Tạo phòng và mời bạn' }).click()
  const label = await owner.getByRole('img', { name: /Mã phòng/ }).getAttribute('aria-label')
  const code = label!.replace('Mã phòng', '').replace(/\s/g, '')
  await expect(owner.getByRole('button', { name: 'Còn thiếu 3 người' })).toBeDisabled()

  await joinRoom(guest, code, 'Bình')
  await expect(guest.getByRole('button', { name: /Thêm bot/ })).toHaveCount(0)
  await owner.getByRole('button', { name: 'Thêm bot cho đủ 6 người' }).click()
  await expect(owner.getByRole('button', { name: 'Chờ Bình sẵn sàng' })).toBeDisabled()
  await guest.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()

  // Đổi bộ vai: thừa Sói thì không cho xong, dùng lại gợi ý là được.
  await owner.getByRole('button', { name: 'Bộ vai', exact: true }).click()
  const deck = owner.getByRole('dialog', { name: 'Bộ vai' })
  await deck.getByRole('button', { name: 'Bớt Ma sói' }).click()
  await expect(deck.getByRole('alert')).toBeVisible()
  await expect(deck.getByRole('button', { name: 'Xong' })).toBeDisabled()
  await deck.getByRole('button', { name: 'Dùng gợi ý' }).click()
  await deck.getByRole('button', { name: 'Xong' }).click()
  // Nút chính luôn trong tầm mắt, không phải cuộn.
  await expect(owner.getByRole('button', { name: 'Bắt đầu · 6 người' })).toBeInViewport({
    ratio: 1,
  })
  await owner.getByRole('button', { name: 'Bắt đầu · 6 người' }).click()

  await Promise.all([owner, guest].map(revealRole))
  await expect(owner.locator('.narrator')).toBeVisible()
  // Đêm: mọi người chỉ thấy cùng một thứ, không có đồng hồ công khai.
  await expect(guest.locator('.join__phase .remote-game__deadline')).toHaveCount(0)
  await playOut([owner, guest], 5)
  await expect(guest.getByText('Chờ chủ phòng mở ván mới…')).toBeVisible()
  await owner.getByRole('button', { name: 'Chơi lại với nhóm này' }).click()
  for (const page of [owner, guest])
    await expect(page.getByRole('button', { name: /Chạm để lật thẻ/ })).toBeVisible()
})

test('máy chủ phòng mất mạng: máy khác giữ ván chạy, có mạng lại thì theo kịp', async ({
  browser,
}) => {
  test.setTimeout(300_000)
  const owner = await openDevice(browser)
  const guest = await openDevice(browser)
  await signInHost(owner)
  await owner.goto('/')
  await owner.getByRole('button', { name: 'Tạo ván mới' }).click()
  await owner.getByRole('button', { name: /Không cần quản trò/ }).click()
  await owner.getByLabel('Tên của bạn').fill('An')
  await owner.getByRole('radio', { name: /Nhanh/ }).check()
  await owner.getByRole('button', { name: 'Tạo phòng và mời bạn' }).click()
  const label = await owner.getByRole('img', { name: /Mã phòng/ }).getAttribute('aria-label')
  await joinRoom(guest, label!.replace('Mã phòng', '').replace(/\s/g, ''), 'Bình')
  await guest.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await owner.getByRole('button', { name: 'Thêm bot cho đủ 6 người' }).click()
  await owner.getByRole('button', { name: 'Bắt đầu · 6 người' }).click()
  await Promise.all([owner, guest].map(revealRole))
  await expect(owner.locator('.narrator')).toBeVisible()

  await owner.context().setOffline(true)
  const day = guest.getByRole('heading', { name: 'Ngày 1' }).or(guest.getByText('Ngày 1').first())
  const until = Date.now() + 200_000
  while (!(await day.first().isVisible()) && !(await result(guest).isVisible())) {
    expect(Date.now(), 'ván đứng khi máy chủ phòng mất mạng').toBeLessThan(until)
    if (!(await act(guest))) await guest.waitForTimeout(300)
  }
  await owner.context().setOffline(false)
  await expect(
    owner
      .getByText(/Ngày 1/)
      .or(result(owner))
      .first(),
  ).toBeVisible({
    timeout: 30_000,
  })
})

test('bị loại khi chơi một mình: mở ngay được ván mới', async ({ browser }) => {
  test.setTimeout(300_000)
  const page = await openDevice(browser)
  await page.goto('/')
  await page.getByRole('button', { name: 'Chơi ngay với bot' }).click()
  await page.getByLabel('Tên của bạn').fill('Lan')
  await page.getByRole('radio', { name: /10 người/ }).check()
  await page.getByRole('button', { name: 'Bắt đầu' }).click()
  await revealRole(page)
  const fresh = page.getByRole('button', { name: 'Chơi ván mới' })
  const until = Date.now() + 240_000
  while (!(await fresh.isVisible())) {
    expect(Date.now(), 'chơi mãi không bị loại').toBeLessThan(until)
    if (await result(page).isVisible()) {
      await page.getByRole('button', { name: 'Chơi ván nữa' }).click()
      await revealRole(page)
    }
    if (!(await act(page))) await page.waitForTimeout(100)
  }
  await fresh.click()
  await revealRole(page)
  await expect(page.locator('.narrator')).toBeVisible()
  await expect(page.getByText('Bạn đang còn sống')).toBeVisible()
})

test('chủ phòng rời phòng chờ: người còn lại thành chủ phòng và bắt đầu được', async ({
  browser,
}) => {
  const owner = await openDevice(browser)
  const guest = await openDevice(browser)
  await signInHost(owner)
  await owner.goto('/')
  await owner.getByRole('button', { name: 'Tạo ván mới' }).click()
  await owner.getByRole('button', { name: /Không cần quản trò/ }).click()
  await owner.getByLabel('Tên của bạn').fill('An')
  await owner.getByRole('button', { name: 'Tạo phòng và mời bạn' }).click()
  const label = await owner.getByRole('img', { name: /Mã phòng/ }).getAttribute('aria-label')
  await joinRoom(guest, label!.replace('Mã phòng', '').replace(/\s/g, ''), 'Bình')
  await expect(guest.getByRole('button', { name: 'Sẵn sàng', exact: true })).toBeVisible()
  await owner.getByRole('button', { name: 'Rời phòng', exact: true }).click()
  await owner.getByRole('alertdialog').getByRole('button', { name: 'Rời phòng' }).click()
  await guest.getByRole('button', { name: 'Thêm bot cho đủ 6 người' }).click()
  await guest.getByRole('button', { name: 'Bắt đầu · 6 người' }).click()
  await revealRole(guest)
  await expect(guest.locator('.narrator')).toBeVisible()
})
