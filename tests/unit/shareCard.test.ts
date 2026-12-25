import { describe, expect, it } from 'vitest'
import { shareCopy } from '../../src/features/result/shareCard'
import type { PublicState } from '../../supabase/functions/_shared/engine/index.ts'

const player = (id: string, name: string, role: string) => ({
  id,
  name,
  role: { id: role, name: role, team: 'village', icon: 'house' },
})
const pub = {
  day: 3,
  players: [player('a', 'An', 'Tiên tri'), player('b', 'Bình', 'Ma sói')],
  result: { title: 'Phe Dân làng chiến thắng', reason: 'Bình là Sói cuối', winners: ['a'] },
} as unknown as PublicState

describe('chữ trên ảnh khoe kết quả', () => {
  it('người chơi: vai của mình và thắng hay thua', () => {
    expect(shareCopy(pub, 'a')).toMatchObject({
      title: 'Tiên tri',
      detail: 'và phe tôi đã thắng',
      meta: '2 người chơi · 3 đêm',
    })
    expect(shareCopy(pub, 'b')).toMatchObject({ title: 'Ma sói', detail: 'và phe tôi đã thua' })
  })

  it('quản trò: phe thắng; không ảnh nào có tên người chơi', () => {
    expect(shareCopy(pub)).toMatchObject({ title: 'Phe Dân làng chiến thắng', detail: '' })
    for (const me of [undefined, 'a', 'b'])
      expect(JSON.stringify(shareCopy(pub, me))).not.toMatch(/An\b|Bình/)
  })

  it('ván chưa có kết quả thì không có ảnh', () => {
    expect(shareCopy({ ...pub, result: null }, 'a')).toBeNull()
  })
})
