import type { Point } from './moveBudget.ts'

export type Facing = 'left' | 'right'

export type MoveMessage = Point & { facing: Facing; moving: boolean }

export function parseMove(message: unknown): MoveMessage | null {
  if (typeof message !== 'object' || message === null) return null
  const { x, y, facing, moving } = message as Record<string, unknown>
  if (typeof x !== 'number' || typeof y !== 'number') return null
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  if (facing !== 'left' && facing !== 'right') return null
  if (typeof moving !== 'boolean') return null
  return { x, y, facing, moving }
}
