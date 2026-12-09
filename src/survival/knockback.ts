import { KNOCKBACK_PX } from '../constants.ts'
import type { Point } from '../movement/moveBudget.ts'
import type { Arena } from './collision.ts'

export function knockedBack(from: Point, direction: 1 | -1, arena: Arena): Point {
  let position = { x: from.x, y: from.y }
  for (let step = 1; step <= KNOCKBACK_PX; step++) {
    const next = { x: from.x + direction * step, y: from.y }
    if (arena.isBlocked(next)) break
    position = next
  }
  return position
}
