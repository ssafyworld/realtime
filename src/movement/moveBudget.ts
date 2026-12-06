import { MAP_HEIGHT, MAP_WIDTH, MOVE_BUDGET_CAP, MOVE_REFILL_PER_SECOND } from '../constants.ts'

export type Point = { x: number; y: number }

export type MoveBudget = { tokens: number; lastAt: number }

export type MoveResult = { accepted: boolean; position: Point }

export function createMoveBudget(now: number): MoveBudget {
  return { tokens: MOVE_BUDGET_CAP, lastAt: now }
}

export function clampToMap(point: Point): Point {
  return {
    x: Math.min(Math.max(point.x, 0), MAP_WIDTH),
    y: Math.min(Math.max(point.y, 0), MAP_HEIGHT),
  }
}

export function applyMove(budget: MoveBudget, from: Point, requested: Point, now: number): MoveResult {
  const elapsedSeconds = Math.max(0, now - budget.lastAt) / 1000
  budget.tokens = Math.min(MOVE_BUDGET_CAP, budget.tokens + elapsedSeconds * MOVE_REFILL_PER_SECOND)
  budget.lastAt = now

  const target = clampToMap(requested)
  const distance = Math.hypot(target.x - from.x, target.y - from.y)

  // TODO 벽 검사: 맵 충돌 데이터가 완성되면 이 위치에서 from→target 경로가 벽을 통과하는지 검사한다
  if (!(distance <= budget.tokens)) {
    return { accepted: false, position: { x: from.x, y: from.y } }
  }

  budget.tokens -= distance
  return { accepted: true, position: target }
}
