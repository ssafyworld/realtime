import { describe, expect, it } from 'vitest'

import { MOVE_REFILL_PER_SECOND, VELOCITY_MAX_GAP_MS } from '../src/constants.ts'
import { createMotionSample, estimateVelocity, type MotionSample } from '../src/movement/velocity.ts'

function movingSample(overrides: Partial<MotionSample> = {}): MotionSample {
  return { x: 100, y: 100, at: 1000, moving: true, vx: 0, vy: 0, ...overrides }
}

describe('estimateVelocity', () => {
  it('멈춰 있다가 처음 움직일 때는 0이다', () => {
    const previous = createMotionSample(100, 100, 0)
    expect(estimateVelocity(previous, { x: 117, y: 100, at: 66, moving: true })).toEqual({ vx: 0, vy: 0 })
  })

  it('연속 이동이면 두 위치의 거리와 시간으로 속도를 구한다', () => {
    const previous = movingSample({ vx: 260 })
    const next = { x: 117.16, y: 100, at: 1066, moving: true }
    const { vx, vy } = estimateVelocity(previous, next)
    expect(vx).toBeGreaterThan(255)
    expect(vx).toBeLessThanOrEqual(MOVE_REFILL_PER_SECOND)
    expect(vy).toBe(0)
  })

  it('이전 속도와 섞어서 한 번의 튐을 줄인다', () => {
    const previous = movingSample({ vx: 260 })
    const { vx } = estimateVelocity(previous, { x: 117, y: 100, at: 1005, moving: true })
    expect(vx).toBe(260)
  })

  it('멈췄다고 보고하면 0이다', () => {
    const previous = movingSample({ vx: 260 })
    expect(estimateVelocity(previous, { x: 117, y: 100, at: 1066, moving: false })).toEqual({ vx: 0, vy: 0 })
  })

  it('메시지 사이가 너무 길면 0이다', () => {
    const previous = movingSample({ vx: 260 })
    const next = { x: 200, y: 100, at: 1000 + VELOCITY_MAX_GAP_MS + 1, moving: true }
    expect(estimateVelocity(previous, next)).toEqual({ vx: 0, vy: 0 })
  })

  it('같은 시각이거나 시간이 거꾸로 가면 0이다', () => {
    const previous = movingSample({ vx: 260 })
    expect(estimateVelocity(previous, { x: 117, y: 100, at: 1000, moving: true })).toEqual({ vx: 0, vy: 0 })
    expect(estimateVelocity(previous, { x: 117, y: 100, at: 900, moving: true })).toEqual({ vx: 0, vy: 0 })
  })

  it('속도 크기는 서버가 허용하는 최대 속도를 넘지 않는다', () => {
    const previous = movingSample({ vx: 260 })
    const { vx, vy } = estimateVelocity(previous, { x: 300, y: 300, at: 1010, moving: true })
    expect(Math.hypot(vx, vy)).toBeLessThanOrEqual(MOVE_REFILL_PER_SECOND + 1)
  })
})
