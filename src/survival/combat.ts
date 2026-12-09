import { ATTACK_RANGE_X, ATTACK_RANGE_Y } from '../constants.ts'
import type { Point } from '../movement/moveBudget.ts'
import type { Arena } from './collision.ts'

export type Combatant = Point & { facing: string; stunnedUntil: number }

export function inReach(from: Point, to: Point, arena: Arena): boolean {
  return (
    Math.abs(to.x - from.x) <= ATTACK_RANGE_X &&
    Math.abs(to.y - from.y) <= ATTACK_RANGE_Y &&
    arena.canSee(from, to)
  )
}

function nearest(
  self: Combatant,
  others: Iterable<[string, Combatant]>,
  arena: Arena,
  matches: (id: string, other: Combatant) => boolean,
): string | null {
  let found: string | null = null
  let best = Infinity
  for (const [id, other] of others) {
    if (!matches(id, other) || !inReach(self, other, arena)) continue
    const distance = Math.hypot(other.x - self.x, other.y - self.y)
    if (distance < best) {
      found = id
      best = distance
    }
  }
  return found
}

export function attackTarget(
  selfId: string,
  self: Combatant,
  others: Iterable<[string, Combatant]>,
  arena: Arena,
): string | null {
  const direction = self.facing === 'left' ? -1 : 1
  return nearest(
    self,
    others,
    arena,
    (id, other) => id !== selfId && other.stunnedUntil === 0 && (other.x - self.x) * direction >= 0,
  )
}

export function robTarget(
  selfId: string,
  self: Combatant,
  others: Iterable<[string, Combatant]>,
  arena: Arena,
): string | null {
  return nearest(self, others, arena, (id, other) => id !== selfId && other.stunnedUntil > 0)
}
