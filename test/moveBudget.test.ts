import { describe, expect, it } from 'vitest'

import { MAP_HEIGHT, MAP_WIDTH, MOVE_BUDGET_CAP, MOVE_REFILL_PER_SECOND } from '../src/constants.ts'
import { applyMove, clampToMap, createMoveBudget } from '../src/movement/moveBudget.ts'

describe('applyMove', () => {
  it('예산 안의 이동은 받아들인다', () => {
    const budget = createMoveBudget(0)
    const result = applyMove(budget, { x: 100, y: 100 }, { x: 200, y: 100 }, 0)
    expect(result).toEqual({ accepted: true, position: { x: 200, y: 100 } })
    expect(budget.tokens).toBe(MOVE_BUDGET_CAP - 100)
  })

  it('예산보다 먼 이동은 마지막 정상 위치로 돌려보낸다', () => {
    const budget = createMoveBudget(0)
    const result = applyMove(budget, { x: 100, y: 100 }, { x: 1500, y: 100 }, 0)
    expect(result).toEqual({ accepted: false, position: { x: 100, y: 100 } })
    expect(budget.tokens).toBe(MOVE_BUDGET_CAP)
  })

  it('정상 속도로 계속 걸으면 계속 통과한다', () => {
    const budget = createMoveBudget(0)
    let x = 100
    for (let tick = 1; tick <= 150; tick++) {
      const next = x + MOVE_REFILL_PER_SECOND / 15
      const result = applyMove(budget, { x, y: 100 }, { x: next, y: 100 }, (tick * 1000) / 15)
      expect(result.accepted).toBe(true)
      x = result.position.x
    }
  })

  it('예산이 바닥나면 시간이 지나야 다시 움직인다', () => {
    const budget = createMoveBudget(0)
    const first = applyMove(budget, { x: 0, y: 0 }, { x: MOVE_BUDGET_CAP, y: 0 }, 0)
    expect(first.accepted).toBe(true)
    const tooSoon = applyMove(budget, { x: MOVE_BUDGET_CAP, y: 0 }, { x: MOVE_BUDGET_CAP + 100, y: 0 }, 0)
    expect(tooSoon.accepted).toBe(false)
    const later = applyMove(budget, { x: MOVE_BUDGET_CAP, y: 0 }, { x: MOVE_BUDGET_CAP + 100, y: 0 }, 500)
    expect(later.accepted).toBe(true)
  })

  it('쉬는 동안 예산은 상한까지만 찬다', () => {
    const budget = createMoveBudget(0)
    applyMove(budget, { x: 0, y: 0 }, { x: 0, y: 0 }, 60_000)
    expect(budget.tokens).toBe(MOVE_BUDGET_CAP)
  })

  it('시계가 거꾸로 가도 예산이 늘지 않는다', () => {
    const budget = createMoveBudget(1000)
    budget.tokens = 10
    applyMove(budget, { x: 0, y: 0 }, { x: 0, y: 0 }, 0)
    expect(budget.tokens).toBe(10)
  })

  it('맵 밖 좌표는 경계로 잘라서 처리한다', () => {
    const budget = createMoveBudget(0)
    const result = applyMove(budget, { x: MAP_WIDTH - 10, y: MAP_HEIGHT - 10 }, { x: MAP_WIDTH + 50, y: MAP_HEIGHT + 50 }, 0)
    expect(result.position).toEqual({ x: MAP_WIDTH, y: MAP_HEIGHT })
  })

  it('NaN은 거부한다', () => {
    const budget = createMoveBudget(0)
    const result = applyMove(budget, { x: 5, y: 5 }, { x: Number.NaN, y: 5 }, 0)
    expect(result).toEqual({ accepted: false, position: { x: 5, y: 5 } })
  })
})

describe('clampToMap', () => {
  it('음수 좌표를 0으로 올린다', () => {
    expect(clampToMap({ x: -5, y: -1 })).toEqual({ x: 0, y: 0 })
  })
})
