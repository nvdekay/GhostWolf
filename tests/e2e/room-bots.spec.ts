import { expect, test, type Page } from './fixtures'
import {
  createRemoteRoom,
  curtainGone,
  dealAndSend,
  joinRoom,
  openDevice,
  revealRole,
  signInHost,
} from './helpers'

/** Quản trò bấm nút kế tiếp, người chơi trả lời khi tới lượt, tới khi có kết quả. */
async function playToResult(host: Page, player: Page) {
  const next = host
    .getByRole('alertdialog')
    .getByRole('button', { name: /^(Xác nhận loại|Công bố kết quả)$/ })
    .or(
      host.getByRole('button', {
        name: /^(Khóa lượt và áp dụng|Trời sáng.*|Bắt đầu thảo luận|Chuyển sang bỏ phiếu|Loại Bot .*|Loại An|Bỏ phiếu lại giữa.*|Không loại ai.*|Đi ngủ.*)$/,
      }),
    )
  const mine = player.getByRole('region', { name: 'Hành động bí mật' })
  await expect(async () => {
    await curtainGone(host)
    if ((await mine.isVisible()) && (await mine.getByText('Chưa gửi').isVisible())) {
      const target = mine.locator('.remote-prompt__targets button').first()
      if (await target.isVisible()) await target.click({ timeout: 1000 })
      await mine.locator('.btn-block').click({ timeout: 1000 })
    }
    for (const button of (await next.all()).reverse())
      if (await button.isEnabled()) {
        await button.click({ timeout: 1000 })
        break
      }
    await expect(host.locator('.result')).toBeVisible({ timeout: 700 })
  }).toPass({ timeout: 200_000, intervals: [100] })
}

test('nhóm thiếu người: quản trò thêm bot, chơi trọn ván rồi chơi lại', async ({ browser }) => {
  test.setTimeout(260_000)
  const host = await openDevice(browser, 1280, 860)
  const player = await openDevice(browser)
  const code = await createRemoteRoom(host)
  await joinRoom(player, code, 'An')
  await player.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()

  for (let n = 1; n <= 4; n++) {
    await host.getByRole('button', { name: 'Thêm bot' }).click()
    await expect(host.getByText('Bot · luôn sẵn sàng')).toHaveCount(n)
  }
  await expect(player.getByRole('button', { name: 'Thêm bot' })).toHaveCount(0)
  await host
    .getByRole('button', { name: /Mời Bot .* rời phòng/ })
    .first()
    .click()
  await expect(host.getByText('Bot · luôn sẵn sàng')).toHaveCount(3)

  await host.getByRole('button', { name: 'Chốt phòng · 4 người' }).click()
  await dealAndSend(host)
  await expect(host.getByText('3/4 người đã xem vai').first()).toBeVisible()
  await revealRole(player)
  await expect(host.getByText('4/4 người đã xem vai').first()).toBeVisible()
  await host.getByRole('button', { name: /Bắt đầu Đêm 1/ }).click()
  await curtainGone(host)

  // Tải lại máy quản trò giữa đêm: ván và lượt của bot vẫn còn nguyên.
  await host.reload()
  await expect(host.locator('.remote-progress')).toBeVisible()
  await playToResult(host, player)
  await expect(player.getByRole('button', { name: 'Khoe kết quả' })).toBeVisible()

  await host.getByRole('button', { name: 'Chơi lại với nhóm này' }).click()
  await host.getByRole('button', { name: /Chia vai ngẫu nhiên/ }).click()
  await host.getByRole('button', { name: /Gửi vai cho người chơi/ }).click()
  await expect(host.getByText('3/4 người đã xem vai').first()).toBeVisible()
  await revealRole(player)
})

test('chơi cùng phòng không có nút thêm bot', async ({ browser }) => {
  const host = await openDevice(browser)
  await signInHost(host)
  await host.goto('/')
  await host.getByRole('button', { name: 'Tạo ván mới' }).click()
  await host.getByRole('button', { name: /Quản trò/ }).click()
  await host.getByRole('button', { name: /Tạo phòng và lấy mã/ }).click()
  await expect(host.getByLabel('Thêm người không dùng điện thoại')).toBeVisible()
  await expect(host.getByRole('button', { name: 'Thêm bot' })).toHaveCount(0)
})
