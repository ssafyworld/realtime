import { SURVIVAL_INTERVAL_MS, SURVIVAL_MATCH_MS } from '../constants.ts'

export type MatchSlot = {
  startedAt: number
  endsAt: number
  nextStartsAt: number
}

export function slotAt(now: number, offsetMs = 0): MatchSlot {
  const shifted = now + offsetMs
  const startedAt = shifted - (shifted % SURVIVAL_INTERVAL_MS) - offsetMs
  return { startedAt, endsAt: startedAt + SURVIVAL_MATCH_MS, nextStartsAt: startedAt + SURVIVAL_INTERVAL_MS }
}
