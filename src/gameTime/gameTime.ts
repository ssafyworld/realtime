import { GAME_TIME_CYCLE_MS, GAME_TIME_PHASES, type GameTimePhase } from '../constants.ts'

export type PhaseWindow = {
  phase: GameTimePhase
  startedAt: number
  endsAt: number
}

export function phaseAt(now: number): PhaseWindow {
  const offset = ((now % GAME_TIME_CYCLE_MS) + GAME_TIME_CYCLE_MS) % GAME_TIME_CYCLE_MS
  let phaseStart = 0
  for (const phase of GAME_TIME_PHASES) {
    if (offset < phaseStart + phase.ms) {
      const startedAt = now - (offset - phaseStart)
      return { phase: phase.name, startedAt, endsAt: startedAt + phase.ms }
    }
    phaseStart += phase.ms
  }
  throw new Error('unreachable game time phase')
}
