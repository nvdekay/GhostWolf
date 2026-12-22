import { expect, test } from './fixtures'
import { createRemoteRoom, joinRoom, openDevice } from './helpers'

test('tab mới giành quyền điều khiển và tab cũ chuyển sang chỉ dẫn an toàn', async ({
  browser,
}) => {
  const host = await openDevice(browser, 1280, 860)
  const playerContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const first = await playerContext.newPage()

  const code = await createRemoteRoom(host)

  await joinRoom(first, code, 'Cùng tài khoản')
  await expect(first.getByRole('heading', { name: 'Đã vào phòng' })).toBeVisible()

  const second = await playerContext.newPage()
  await second.goto(`/?join=${code}`)
  await expect(second.getByRole('heading', { name: 'Đã vào phòng' })).toBeVisible()
  await second.getByRole('button', { name: 'Sẵn sàng', exact: true }).click()
  await expect(host.getByText('Đã sẵn sàng')).toHaveCount(1)
  await expect(first.getByRole('heading', { name: 'Thiết bị khác đang điều khiển' })).toBeVisible()
})
