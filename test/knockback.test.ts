import { describe, expect, it } from 'vitest'

import { knockedBack } from '../src/survival/knockback.ts'
import { arenaWith } from './arena.ts'

describe('넉백', () => {
  it('벽이 없으면 때린 방향으로 32px 밀린다', () => {
    const arena = arenaWith()
    expect(knockedBack({ x: 500, y: 500 }, 1, arena)).toEqual({ x: 532, y: 500 })
    expect(knockedBack({ x: 500, y: 500 }, -1, arena)).toEqual({ x: 468, y: 500 })
  })

  it('벽 앞에서 멈춘다', () => {
    const arena = arenaWith([[12, 11]])
    const result = knockedBack({ x: 540, y: 490 }, 1, arena)
    expect(result.x).toBeGreaterThan(540)
    expect(result.x).toBeLessThan(572)
    expect(arena.isBlocked(result)).toBe(false)
  })
})
