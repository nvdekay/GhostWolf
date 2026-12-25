import { expect, test } from '@playwright/test'
import { serviceClient } from '../integration/env.ts'
import { createRemoteRoom, joinRoom, openDevice } from './helpers'

test('người chơi trong phòng gửi báo lỗi kèm mã phòng', async ({ browser }) => {
  const host = await openDevice(browser)
  const player = await openDevice(browser)
  const code = await createRemoteRoom(host)
  await joinRoom(player, code, 'An')

  const text = `Không thấy nút sẵn sàng ${code}`
  await player.getByRole('button', { name: 'Góp ý, báo lỗi' }).click()
  const sheet = player.getByRole('dialog', { name: 'Góp ý, báo lỗi' })
  await expect(sheet.getByRole('button', { name: 'Gửi' })).toBeDisabled()
  await sheet.getByLabel('Nội dung').fill(text)

  // Mất mạng: giữ nguyên nội dung để gửi lại.
  await player.route('**/rpc/submit_feedback', (route) => route.abort(), { times: 1 })
  await sheet.getByRole('button', { name: 'Gửi' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Không kết nối được máy chủ')
  await sheet.getByRole('button', { name: 'Gửi' }).click()
  await expect(player.getByText('Đã gửi. Cảm ơn bạn!')).toBeVisible()
  await expect(sheet).toHaveCount(0)

  const { data } = await serviceClient()
    .from('feedback')
    .select('kind,room_code,as_host')
    .eq('body', text)
  expect(data).toEqual([{ kind: 'bug', room_code: code, as_host: false }])
})

test('gửi ý tưởng từ trang chủ, không cần phòng', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Góp ý, báo lỗi' }).click()
  await page.getByRole('button', { name: 'Ý tưởng' }).click()
  await page.getByLabel('Nội dung').fill('Thêm vai mới')
  await page.getByRole('button', { name: 'Gửi' }).click()
  await expect(page.getByText('Đã gửi. Cảm ơn bạn!')).toBeVisible()
})
