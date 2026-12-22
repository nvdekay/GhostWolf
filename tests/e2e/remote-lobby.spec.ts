import { expect, test } from './fixtures'
import { createRemoteRoom, joinRoom, openDevice } from './helpers'

test('remote lobby: ready, chat, reconnect và moderation', async ({ browser }) => {
  const host = await openDevice(browser, 1280)
  const an = await openDevice(browser)
  const binh = await openDevice(browser)

  const code = await createRemoteRoom(host)

  for (const [page, name] of [
    [an, 'An'],
    [binh, 'Bình'],
  ] as const) {
    await joinRoom(page, code, name)
    await expect(page.getByRole('heading', { name: 'Đã vào phòng' })).toBeVisible()
  }
  for (const name of ['Chi', 'Dũng']) {
    await host.getByLabel('Thêm người không dùng điện thoại').fill(name)
    await host.getByRole('button', { name: 'Thêm', exact: true }).click()
  }

  await expect(host.getByRole('button', { name: 'Chờ 2 người sẵn sàng' })).toBeDisabled()
  await an.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await binh.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await expect(host.getByText('Đã sẵn sàng')).toHaveCount(2)
  await expect(host.getByRole('button', { name: /Chốt phòng · 4 người/ })).toBeEnabled()

  await an.getByLabel('Tin nhắn').fill('Xin chào từ An')
  await an.getByRole('button', { name: 'Gửi', exact: true }).click()
  await expect(host.getByText('Xin chào từ An')).toBeVisible()
  await expect(binh.getByText('Xin chào từ An')).toBeVisible()

  await binh.reload()
  await expect(binh.getByText('Xin chào từ An')).toBeVisible()
  await host
    .getByText('Xin chào từ An')
    .locator('..')
    .getByRole('button', { name: 'Xóa tin nhắn' })
    .click()
  await expect(an.getByText('Tin nhắn đã bị quản trò xóa')).toBeVisible()

  await host.getByRole('button', { name: /Chốt phòng · 4 người/ }).click()
  await expect(an.getByRole('heading', { name: 'Phòng đã chốt' })).toBeVisible()
})
