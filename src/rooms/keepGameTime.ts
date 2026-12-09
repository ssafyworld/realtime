import type { Room } from '@colyseus/core'

import type { PhaseWindow } from '../gameTime/gameTime.ts'

type GameTimeState = {
  timePhase: string
  timePhaseStartedAt: number
  timePhaseEndsAt: number
}

export function keepGameTime(clock: Room['clock'], state: GameTimeState, phase: (now: number) => PhaseWindow) {
  const now = Date.now()
  const current = phase(now)
  state.timePhase = current.phase
  state.timePhaseStartedAt = current.startedAt
  state.timePhaseEndsAt = current.endsAt
  clock.setTimeout(() => keepGameTime(clock, state, phase), Math.max(current.endsAt - now, 1))
}
