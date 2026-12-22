import { expect, test, type Page } from './fixtures'
import { createRemoteRoom, dealAndSend, joinReadyAndLock, openDevice, revealRole } from './helpers'

test('remote night: hai Sói reconnect, chat kín, gửi và khóa lựa chọn', async ({ browser }) => {
  const host = await openDevice(browser, 1280, 860)
  const players = await Promise.all(Array.from({ length: 4 }, () => openDevice(browser)))

  const code = await createRemoteRoom(host)

  await joinReadyAndLock(
    host,
    code,
    players.map((page, i) => ({ page, name: `Người ${i + 1}` })),
  )

  // Bộ 2 Sói + 2 Dân bảo đảm có hai client cùng dùng chat kín.
  await host.getByRole('button', { name: 'Thêm một Ma sói' }).click()
  await host.getByRole('button', { name: 'Bớt một Tiên tri' }).click()
  await expect(host.getByText('Khớp 4/4 người')).toBeVisible()
  await dealAndSend(host)

  const wolves: Page[] = []
  const villagers: Page[] = []
  for (const page of players) {
    const role = await revealRole(page)
    ;(role === 'Ma sói' ? wolves : villagers).push(page)
  }
  expect(wolves).toHaveLength(2)
  expect(villagers).toHaveLength(2)
  await expect(host.getByText('4/4 người đã xem vai').first()).toBeVisible()
  await host.getByRole('button', { name: /Bắt đầu Đêm 1/ }).click()

  await expect(wolves[0]!.getByRole('heading', { name: 'Ma sói' })).toBeVisible()
  await expect(villagers[0]!.getByText(/chờ trong im lặng/i)).toBeVisible()
  await wolves[0]!.getByLabel('Tin nhắn').fill('Cùng chọn mục tiêu đầu tiên')
  await wolves[0]!.getByRole('button', { name: 'Gửi', exact: true }).click()
  await expect(wolves[1]!.getByText('Cùng chọn mục tiêu đầu tiên')).toBeVisible()
  await expect(villagers[0]!.getByText('Cùng chọn mục tiêu đầu tiên')).toHaveCount(0)

  // Snapshot server dựng lại đúng prompt sau refresh.
  await wolves[0]!.reload()
  await expect(wolves[0]!.getByRole('heading', { name: 'Ma sói' })).toBeVisible()
  const victim = await wolves[0]!.locator('.remote-prompt__targets button').first().textContent()
  for (const wolf of wolves) {
    await wolf.getByRole('button', { name: victim!, exact: true }).click()
    await wolf.getByRole('button', { name: 'Xác nhận hành động' }).click()
    await expect(wolf.getByText(/Đã ghi nhận · lần 1/)).toBeVisible()
  }

  await expect(host.getByText('Remote · 2/2 đã gửi')).toBeVisible()
  await host.getByRole('button', { name: 'Khóa lượt và áp dụng' }).click()
  await expect(host.getByRole('button', { name: /Trời sáng/ })).toBeVisible()
  for (const wolf of wolves) {
    await expect(wolf.getByRole('heading', { name: /xem lại kết quả đêm/i })).toBeVisible()
    await expect(wolf.getByLabel('Tin nhắn')).toHaveCount(0)
  }
})
