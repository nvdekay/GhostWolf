import { expect, test, type Page } from './fixtures'
import {
  createRemoteRoom,
  curtainGone,
  dealAndSend,
  joinReadyAndLock,
  openDevice,
  revealRole,
} from './helpers'

interface PlayerClient {
  page: Page
  name: string
  role?: string | null
}

test('remote full flow: role → night → discussion → private vote → result', async ({ browser }) => {
  const host = await openDevice(browser, 1280, 860)
  const players: PlayerClient[] = await Promise.all(
    ['An', 'Bình', 'Chi', 'Dũng'].map(async (name) => ({ page: await openDevice(browser), name })),
  )

  const code = await createRemoteRoom(host)

  await joinReadyAndLock(host, code, players)

  // Bộ một Sói + ba Dân tạo một đêm và một vòng vote quyết định được toàn ván.
  await host.getByRole('button', { name: 'Bớt một Tiên tri' }).click()
  await host.getByRole('button', { name: 'Thêm một Dân làng' }).click()
  await dealAndSend(host)

  for (const player of players) player.role = await revealRole(player.page)
  const wolf = players.find((player) => player.role === 'Ma sói')!
  const villagers = players.filter((player) => player.role === 'Dân làng')
  expect(villagers).toHaveLength(3)

  await expect(host.getByText('4/4 người đã xem vai').first()).toBeVisible()
  await host.getByRole('button', { name: /Bắt đầu Đêm 1/ }).click()
  await wolf.page.getByLabel('Tin nhắn').fill('Bí mật của Sói sau trận mới được mở')
  await wolf.page.getByRole('button', { name: 'Gửi', exact: true }).click()
  await expect(villagers[1]!.page.getByText('Bí mật của Sói sau trận mới được mở')).toHaveCount(0)
  await wolf.page.getByRole('button', { name: villagers[0]!.name, exact: true }).click()
  await wolf.page.getByRole('button', { name: 'Xác nhận hành động' }).click()
  await expect(host.getByText('Remote · 1/1 đã gửi')).toBeVisible()
  await host.getByRole('button', { name: 'Khóa lượt và áp dụng' }).click()
  await host.getByRole('button', { name: /Trời sáng/ }).click()
  await curtainGone(host)

  const victim = villagers[0]!
  await expect(victim.page.getByText(/Bạn đã bị loại/)).toBeVisible()
  await host.getByRole('button', { name: 'Bắt đầu thảo luận' }).click()
  const alive = players.filter((player) => player !== victim)
  await alive[0]!.page.getByLabel('Tin nhắn').fill('Bắt đầu thảo luận online')
  await alive[0]!.page.getByRole('button', { name: 'Gửi', exact: true }).click()
  await expect(alive[1]!.page.getByText('Bắt đầu thảo luận online')).toBeVisible()
  await expect(victim.page.getByLabel('Tin nhắn')).toBeDisabled()

  await host.getByRole('button', { name: 'Chuyển sang bỏ phiếu' }).click()
  await alive[0]!.page.context().setOffline(true)
  await alive[0]!.page.context().setOffline(false)
  await alive[0]!.page.reload()
  for (const player of alive) {
    await expect(player.page.getByRole('heading', { name: 'Bỏ phiếu', level: 1 })).toBeVisible()
    await player.page.getByRole('button', { name: wolf.name, exact: true }).click()
    await player.page.getByRole('button', { name: 'Gửi phiếu' }).click()
    await expect(player.page.getByText(/Đã ghi nhận · lần 1/)).toBeVisible()
  }
  await expect(victim.page.getByRole('heading', { name: 'Bỏ phiếu', level: 1 })).toBeVisible()
  await expect(victim.page.getByRole('button', { name: 'Gửi phiếu' })).toHaveCount(0)

  await expect(host.getByText('Remote · 3/3 đã gửi')).toBeVisible()
  await host.getByRole('button', { name: 'Khóa lượt và áp dụng' }).click()
  await expect(alive[0]!.page.getByRole('heading', { name: 'Kết quả bỏ phiếu' })).toBeVisible()
  await expect(alive[0]!.page.getByText(`${wolf.name}: 3 phiếu`)).toBeVisible()
  await host.getByRole('button', { name: `Loại ${wolf.name}` }).click()
  await host.getByRole('alertdialog').getByRole('button', { name: 'Xác nhận loại' }).click()
  await host.getByRole('alertdialog').getByRole('button', { name: 'Công bố kết quả' }).click()

  for (const player of players)
    await expect(
      player.page.getByRole('heading', { name: 'Phe Dân làng chiến thắng' }),
    ).toBeVisible()
  await expect(villagers[1]!.page.getByText('Bí mật của Sói sau trận mới được mở')).toBeVisible()
  // Ảnh khoe kết quả: vẽ ngay trên máy, tải về được.
  await wolf.page.getByRole('button', { name: 'Khoe kết quả' }).click()
  const share = wolf.page.getByRole('dialog', { name: 'Khoe kết quả' })
  await expect(share.getByRole('img', { name: 'Đêm nay tôi là Ma sói' })).toBeVisible()
  const download = wolf.page.waitForEvent('download')
  await share.getByRole('link', { name: 'Tải ảnh' }).click()
  expect((await download).suggestedFilename()).toBe('ghostwolf.png')
  await share.getByRole('button', { name: 'Đóng' }).click()
  const afterGameChat = victim.page.getByRole('region', { name: 'Chat', exact: true })
  await afterGameChat.getByLabel('Tin nhắn').fill('Người chết chat lại sau trận')
  await afterGameChat.getByRole('button', { name: 'Gửi', exact: true }).click()
  await expect(host.getByText('Người chết chat lại sau trận')).toBeVisible()

  await alive[0]!.page.getByRole('button', { name: 'Tự tổ chức ván của bạn' }).click()
  await expect(alive[0]!.page.getByRole('button', { name: /Quản trò/ })).toBeVisible()
})
