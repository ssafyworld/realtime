import {
  SURVIVAL_ATTACK_COOLDOWN_MS,
  SURVIVAL_JOIN_WINDOW_MS,
  SURVIVAL_MAX_PLAYERS,
  SURVIVAL_MIN_PLAYERS,
  SURVIVAL_STEAL_MS,
  SURVIVAL_STUN_MS,
} from '../constants.ts'

export type SurvivalRules = {
  joinWindowMs: number
  stunMs: number
  cooldownMs: number
  stealMs: number
  minPlayers: number
  maxPlayers: number
}

export const DEFAULT_RULES: SurvivalRules = {
  joinWindowMs: SURVIVAL_JOIN_WINDOW_MS,
  stunMs: SURVIVAL_STUN_MS,
  cooldownMs: SURVIVAL_ATTACK_COOLDOWN_MS,
  stealMs: SURVIVAL_STEAL_MS,
  minPlayers: SURVIVAL_MIN_PLAYERS,
  maxPlayers: SURVIVAL_MAX_PLAYERS,
}
