/*
 * npm run dev:host → mở cửa sổ trình duyệt đã đăng nhập sẵn tài khoản quản trò giả, để thử tay khi
 * chưa cấu hình Google ở local. Chỉ chạy với Supabase local. Đóng cửa sổ là dừng.
 */
import { chromium } from '@playwright/test'
import { signInHost } from '../e2e/helpers.ts'

const browser = await chromium.launch({
  headless: false,
  channel: process.env.PW_CHANNEL ?? 'msedge',
})
const context = await browser.newContext({ viewport: null })
const page = await context.newPage()
await signInHost(page)
await page.goto('http://localhost:5173/')
await page.getByRole('button', { name: 'Đăng xuất' }).waitFor()
console.log('Cửa sổ quản trò đã sẵn sàng.')
page.on('close', () => void browser.close())
await new Promise((resolve) => browser.on('disconnected', resolve))
