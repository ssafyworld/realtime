import { MOVE_REFILL_PER_SECOND, VELOCITY_MAX_GAP_MS, VELOCITY_SMOOTHING } from '../constants.ts'

export type MotionSample = {
  x: number
  y: number
  at: number
  moving: boolean
  vx: number
  vy: number
}

export type Velocity = { vx: number; vy: number }

const STILL: Velocity = { vx: 0, vy: 0 }

export function createMotionSample(x: number, y: number, at: number): MotionSample {
  return { x, y, at, moving: false, vx: 0, vy: 0 }
}

export function estimateVelocity(
  previous: MotionSample,
  next: { x: number; y: number; at: number; moving: boolean },
): Velocity {
  if (!next.moving || !previous.moving) return STILL
  const gap = next.at - previous.at
  if (gap <= 0 || gap > VELOCITY_MAX_GAP_MS) return STILL

  const measuredX = ((next.x - previous.x) / gap) * 1000
  const measuredY = ((next.y - previous.y) / gap) * 1000
  const vx = previous.vx + (measuredX - previous.vx) * VELOCITY_SMOOTHING
  const vy = previous.vy + (measuredY - previous.vy) * VELOCITY_SMOOTHING

  const speed = Math.hypot(vx, vy)
  if (speed > MOVE_REFILL_PER_SECOND) {
    const scale = MOVE_REFILL_PER_SECOND / speed
    return { vx: Math.round(vx * scale), vy: Math.round(vy * scale) }
  }
  return { vx: Math.round(vx), vy: Math.round(vy) }
}
