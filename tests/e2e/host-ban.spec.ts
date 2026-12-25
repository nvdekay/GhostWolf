import { expect, test } from '@playwright/test'
import { rpc, serviceClient } from '../integration/env.ts'
import { createRemoteRoom, joinRoom, openDevice } from './helpers'

test('khóa quản trò: phòng đóng trên mọi máy, tạo phòng bị từ chối tới khi mở khóa', async ({
  browser,
}) => {
  const svc = serviceClient()
  const host = await openDevice(browser, 1280, 860)
  const player = await openDevice(browser)
  const code = await createRemoteRoom(host)
  await joinRoom(player, code, 'An')
  await expect(player.getByRole('heading', { name: 'Đã vào phòng' })).toBeVisible()

  const { data } = await svc.from('rooms').select('host_id').eq('code', code).single()
  const p_host = data!.host_id as string
  const ban = { p_host, p_until: '2099-01-01', p_reason: 'lý do riêng' }
  expect((await rpc(svc, 'admin_ban_host', ban)).error).toBeNull()

  for (const page of [host, player])
    await expect(page.getByRole('heading', { name: 'Phòng đã đóng' })).toBeVisible()
  // Máy quản trò chưa mở màn người chơi vẫn phải có đủ kiểu dáng: nút nằm trong cột hẹp.
  const home = host.getByRole('button', { name: 'Về trang chủ' })
  expect((await home.boundingBox())!.width).toBeLessThan(640)
  await home.click()

  await host.getByRole('button', { name: 'Tạo ván mới' }).click()
  await host.getByRole('button', { name: /Quản trò/ }).click()
  const create = host.getByRole('button', { name: /Tạo phòng và lấy mã/ })
  await create.click()
  await expect(host.getByRole('alert')).toContainText('đang bị khóa đến')
  await expect(host.getByText('lý do riêng')).toHaveCount(0)

  expect((await rpc(svc, 'admin_unban_host', { p_host })).error).toBeNull()
  await create.click()
  await expect(host.getByRole('img', { name: /Mã phòng/ })).toBeVisible()
})
