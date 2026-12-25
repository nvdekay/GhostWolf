import { expect, test, type Page } from '@playwright/test'
import { nextFrame, signInHost } from './helpers'

/** Giả câu trả lời để không đổi trạng thái chung mà các test khác đang dùng. */
async function mockStatus(page: Page, status: object) {
  await page.route('**/rpc/app_status', (route) => route.fulfill({ json: status }))
}

test('ẩn thông báo thì không hiện lại; thông báo mới vẫn hiện', async ({ page }) => {
  await mockStatus(page, { maintenance: false, notice: { id: 'a', text: 'Bảo trì lúc 23:00' } })
  await page.goto('/')
  await expect(page.getByText('Bảo trì lúc 23:00')).toBeVisible()
  await page.getByRole('button', { name: 'Ẩn thông báo' }).click()
  await expect(page.getByText('Bảo trì lúc 23:00')).toHaveCount(0)

  const loaded = page.waitForResponse('**/rpc/app_status')
  await page.reload()
  await loaded
  await nextFrame(page)
  await expect(page.getByText('Bảo trì lúc 23:00')).toHaveCount(0)
  await mockStatus(page, { maintenance: false, notice: { id: 'b', text: 'Đã xong' } })
  await page.reload()
  await expect(page.getByText('Đã xong')).toBeVisible()
})

test('bảo trì: có dải báo, tạo phòng bị từ chối kèm lý do', async ({ page }) => {
  await signInHost(page)
  await mockStatus(page, { maintenance: true, notice: null })
  await page.route('**/rpc/create_room_with_recovery', (route) =>
    route.fulfill({
      status: 400,
      json: { code: 'P0001', details: 'MAINTENANCE', message: 'Ghostwolf đang bảo trì.' },
    }),
  )
  await page.goto('/')
  await expect(page.getByText(/tạm ngừng tạo phòng/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ẩn thông báo' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Tạo ván mới' }).click()
  await page.getByRole('button', { name: /Quản trò/ }).click()
  await page.getByRole('button', { name: /Tạo phòng và lấy mã/ }).click()
  await expect(page.getByRole('alert')).toContainText('Ghostwolf đang bảo trì.')
})
