import { describe, expect, it } from 'vitest'

import { GAME_TIME_CYCLE_MS } from '../src/constants.ts'
import { phaseAt } from '../src/gameTime/gameTime.ts'

const MIN = 60_000

describe('phaseAt', () => {
  it('주기 길이는 90분이다', () => {
    expect(GAME_TIME_CYCLE_MS).toBe(90 * MIN)
  })

  it('주기가 시작되면 해돋이다', () => {
    expect(phaseAt(0)).toEqual({ phase: 'sunrise', startedAt: 0, endsAt: 5 * MIN })
  })

  it('해돋이 끝 1ms 전까지 해돋이다', () => {
    expect(phaseAt(5 * MIN - 1).phase).toBe('sunrise')
  })

  it('5분이 되면 낮이다', () => {
    expect(phaseAt(5 * MIN)).toEqual({ phase: 'day', startedAt: 5 * MIN, endsAt: 55 * MIN })
  })

  it('55분이 되면 해질녘이다', () => {
    expect(phaseAt(55 * MIN)).toEqual({ phase: 'sunset', startedAt: 55 * MIN, endsAt: 60 * MIN })
  })

  it('60분이 되면 밤이다', () => {
    expect(phaseAt(60 * MIN)).toEqual({ phase: 'night', startedAt: 60 * MIN, endsAt: 90 * MIN })
  })

  it('주기 끝 1ms 전까지 밤이다', () => {
    expect(phaseAt(90 * MIN - 1).phase).toBe('night')
  })

  it('90분이 되면 다음 주기의 해돋이다', () => {
    expect(phaseAt(90 * MIN)).toEqual({ phase: 'sunrise', startedAt: 90 * MIN, endsAt: 95 * MIN })
  })

  it('단계 중간에서도 시작과 끝 시각은 단계 경계다', () => {
    expect(phaseAt(30 * MIN + 123)).toEqual({ phase: 'day', startedAt: 5 * MIN, endsAt: 55 * MIN })
  })

  it('큰 epoch 값에서도 경계가 정확하다', () => {
    const cycles = 19_000
    const base = cycles * GAME_TIME_CYCLE_MS
    expect(phaseAt(base + 60 * MIN + 5)).toEqual({
      phase: 'night',
      startedAt: base + 60 * MIN,
      endsAt: base + 90 * MIN,
    })
  })

  it('한 주기 동안 단계 순서는 해돋이, 낮, 해질녘, 밤이다', () => {
    const seen: string[] = []
    for (let t = 0; t < GAME_TIME_CYCLE_MS; t += MIN) {
      const { phase } = phaseAt(t)
      if (seen[seen.length - 1] !== phase) seen.push(phase)
    }
    expect(seen).toEqual(['sunrise', 'day', 'sunset', 'night'])
  })
})
