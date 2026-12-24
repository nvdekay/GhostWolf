import type { Page } from '@playwright/test'
import { hostClient } from '../integration/env.ts'
import { expect, test } from './fixtures'
import { signInHost } from './helpers'

/** Thay trang Google: Supabase trả URL quay thẳng về app với kết quả cho trước. */
const googleReturns = (page: Page, query: string) =>
  page.route('**/auth/v1/user/identities/authorize?*', async (route) => {
    const redirect = new URL(route.request().url()).searchParams.get('redirect_to')
    await route.fulfill({ json: { url: `${redirect}/?${query}` } })
  })

const pickHost = async (page: Page) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Tạo ván mới' }).click()
  await page.getByRole('button', { name: /Quản trò/ }).click()
}

test('chọn Quản trò phải đăng nhập Google rồi vào thẳng màn tạo phòng', async ({ page }) => {
  const { db } = await hostClient()
  const { data } = await db.auth.refreshSession()
  await googleReturns(page, 'code=abc')
  await page.route('**/auth/v1/token?grant_type=pkce*', (route) =>
    route.fulfill({ json: data.session }),
  )

  await pickHost(page)
  await expect(page.getByRole('dialog', { name: 'Đăng nhập để làm quản trò' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Cấu hình phòng' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Tiếp tục với Google' }).click()

  await expect(page.getByRole('heading', { name: 'Cấu hình phòng' })).toBeVisible()
  expect(new URL(page.url()).search).toBe('')
  await page.getByRole('button', { name: /Tạo phòng và lấy mã/ }).click()
  await expect(page.getByRole('img', { name: /Mã phòng/ })).toBeVisible()
})

test('hủy ở trang Google thì vẫn giữ phiên và thử lại được', async ({ page }) => {
  await googleReturns(page, 'error=access_denied&error_code=access_denied')
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Tạo ván mới' })).toBeVisible()
  const user = () => page.evaluate(() => JSON.parse(localStorage.getItem('gw.auth')!).user.id)
  const before = await user()
  await pickHost(page)
  await page.getByRole('button', { name: 'Tiếp tục với Google' }).click()
  await expect(page.getByText('Bạn chưa hoàn tất đăng nhập Google')).toBeVisible()
  expect(await user()).toBe(before)
  expect(new URL(page.url()).search).toBe('')
})

test('Google đã gắn với phiên khác thì chuyển sang tài khoản đó', async ({ page }) => {
  await googleReturns(page, 'error=server_error&error_code=identity_already_exists')
  await pickHost(page)
  await page.getByRole('button', { name: 'Tiếp tục với Google' }).click()
  await expect(page.getByRole('dialog', { name: 'Tài khoản này đã dùng Ghostwolf' })).toBeVisible()

  await page.route('**/auth/v1/authorize?*', (route) => route.fulfill({ body: 'google' }))
  const request = page.waitForRequest('**/auth/v1/authorize?*')
  await page.getByRole('button', { name: 'Tiếp tục với Google' }).click()
  expect(new URL((await request).url()).searchParams.get('provider')).toBe('google')
})

test('trong trình duyệt của Zalo thì hướng dẫn mở Chrome hoặc Safari', async ({ browser }) => {
  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile Safari/537.36 Zalo android/24',
  })
  const page = await context.newPage()
  await pickHost(page)
  await expect(page.getByText(/Mở trang bằng Chrome hoặc Safari/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Tiếp tục với Google' })).toHaveCount(0)
})

test('đăng xuất rồi xóa tài khoản đều quay về phiên ẩn danh', async ({ browser }) => {
  for (const action of ['Đăng xuất', 'Xóa tài khoản']) {
    const page = await (await browser.newContext()).newPage()
    await signInHost(page)
    await page.goto('/')
    await page.getByRole('button', { name: action }).click()
    if (action === 'Xóa tài khoản')
      await page.getByRole('button', { name: 'Xóa vĩnh viễn' }).click()
    await expect(page.getByRole('button', { name: 'Đăng nhập Google' })).toBeVisible()

    // Lần sau vào thẳng tài khoản, không thử liên kết rồi báo trùng.
    await page.route('**/auth/v1/authorize?*', (route) => route.fulfill({ body: 'google' }))
    const request = page.waitForRequest('**/auth/v1/authorize?*')
    await page.getByRole('button', { name: 'Đăng nhập Google' }).click()
    await page.getByRole('button', { name: 'Tiếp tục với Google' }).click()
    await request
  }
})
