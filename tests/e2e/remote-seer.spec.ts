import { expect, test, type Page } from './fixtures'
import { createRemoteRoom, dealAndSend, joinReadyAndLock, openDevice, revealRole } from './helpers'

test('Tiên tri reconnect sau khi soi và phải xác nhận đã xem', async ({ browser }) => {
  const host = await openDevice(browser, 1280, 860)
  const players = await Promise.all(Array.from({ length: 4 }, () => openDevice(browser)))

  const code = await createRemoteRoom(host)

  await joinReadyAndLock(
    host,
    code,
    players.map((page, i) => ({ page, name: `S${i + 1}` })),
  )
  await dealAndSend(host)

  let wolf: Page | undefined
  let seer: Page | undefined
  let wolfName = ''
  for (const [index, page] of players.entries()) {
    const role = await revealRole(page)
    if (role === 'Ma sói') {
      wolf = page
      wolfName = `S${index + 1}`
    }
    if (role === 'Tiên tri') seer = page
  }
  expect(wolf).toBeTruthy()
  expect(seer).toBeTruthy()

  await expect(host.getByText('4/4 người đã xem vai').first()).toBeVisible()
  await host.getByRole('button', { name: /Bắt đầu Đêm 1/ }).click()
  await wolf!.locator('.remote-prompt__targets button').first().click()
  await wolf!.getByRole('button', { name: 'Xác nhận hành động' }).click()
  await expect(host.getByText('Remote · 1/1 đã gửi')).toBeVisible()
  await host.getByRole('button', { name: 'Khóa lượt và áp dụng' }).click()

  await expect(seer!.getByRole('heading', { name: 'Tiên tri' })).toBeVisible()
  await seer!.getByRole('button', { name: wolfName, exact: true }).click()
  await seer!.getByRole('button', { name: 'Xác nhận hành động' }).click()
  await expect(host.getByText('Remote · 1/1 đã gửi')).toBeVisible()
  await host.getByRole('button', { name: 'Khóa lượt và áp dụng' }).click()

  await expect(seer!.getByRole('heading', { name: 'Kết quả soi' })).toBeVisible()
  await expect(
    seer!.locator('.remote-notebook').getByText(new RegExp(`${wolfName}: Ma sói`)),
  ).toBeVisible()
  await seer!.reload()
  await expect(seer!.getByRole('heading', { name: 'Kết quả soi' })).toBeVisible()
  await expect(
    seer!.locator('.remote-notebook').getByText(new RegExp(`${wolfName}: Ma sói`)),
  ).toBeVisible()
  await seer!.getByRole('button', { name: 'Đã xem, đi ngủ' }).click()
  await expect(host.getByText('Remote · 1/1 đã gửi')).toBeVisible()
  await host.getByRole('button', { name: 'Khóa lượt và áp dụng' }).click()
  await expect(host.getByRole('button', { name: /Trời sáng/ })).toBeVisible()
})
