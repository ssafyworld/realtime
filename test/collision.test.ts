import { describe, expect, it } from 'vitest'

import { testArena } from '../src/survival/collision.ts'
import { arenaWith } from './arena.ts'

const column = (x: number): Array<[number, number]> => Array.from({ length: 30 }, (_, row) => [x, row])

describe('벽 판정', () => {
  it('벽에 몸이 겹치면 막힌다', () => {
    const arena = arenaWith([[10, 10]])
    expect(arena.isBlocked({ x: 504, y: 459 })).toBe(true)
    expect(arena.isBlocked({ x: 200, y: 200 })).toBe(false)
  })

  it('벽을 뚫고 지나가는 이동은 거절한다', () => {
    const arena = arenaWith(column(10))
    expect(arena.canMove({ x: 440, y: 459 }, { x: 560, y: 459 })).toBe(false)
    expect(arena.canMove({ x: 440, y: 459 }, { x: 450, y: 459 })).toBe(true)
  })

  it('벽 모서리를 돌아가는 이동은 허용한다', () => {
    const arena = arenaWith([[10, 10]])
    expect(arena.canMove({ x: 430, y: 430 }, { x: 560, y: 520 })).toBe(true)
  })

  it('벽 너머는 보이지 않는다', () => {
    const arena = arenaWith(column(10))
    expect(arena.canSee({ x: 460, y: 459 }, { x: 540, y: 459 })).toBe(false)
    expect(arena.canSee({ x: 380, y: 459 }, { x: 440, y: 459 })).toBe(true)
  })

  it('실제 맵의 시작 지점은 벽과 겹치지 않는다', () => {
    for (let index = 0; index < 200; index++) {
      expect(testArena.isBlocked(testArena.randomSpawn(() => index / 200))).toBe(false)
    }
  })
})
