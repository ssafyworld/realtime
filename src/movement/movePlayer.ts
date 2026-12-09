import { applyMove, clampToMap, type MoveBudget, type Point } from './moveBudget.ts'
import type { MoveMessage } from './moveMessage.ts'
import { estimateVelocity, type MotionSample } from './velocity.ts'

type Mover = { budget: MoveBudget; motion: MotionSample }

type Body = Point & { vx: number; vy: number; facing: string; moving: boolean }

export function movePlayer(
  mover: Mover,
  player: Body,
  requested: MoveMessage,
  now: number,
  canMove: (from: Point, to: Point) => boolean = () => true,
): Point | null {
  const from = { x: player.x, y: player.y }
  const result = canMove(from, clampToMap(requested))
    ? applyMove(mover.budget, from, requested, now)
    : { accepted: false, position: from }
  if (!result.accepted) {
    player.vx = 0
    player.vy = 0
    mover.motion = { ...mover.motion, vx: 0, vy: 0 }
    return result.position
  }
  const velocity = estimateVelocity(mover.motion, {
    x: result.position.x,
    y: result.position.y,
    at: now,
    moving: requested.moving,
  })
  player.x = result.position.x
  player.y = result.position.y
  player.vx = velocity.vx
  player.vy = velocity.vy
  player.facing = requested.facing
  player.moving = requested.moving
  mover.motion = {
    x: player.x,
    y: player.y,
    at: now,
    moving: requested.moving,
    vx: velocity.vx,
    vy: velocity.vy,
  }
  return null
}
