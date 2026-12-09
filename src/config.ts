import {
  BADWORD_THRESHOLD_DEFAULT,
  MAP_HEIGHT,
  MAP_WIDTH,
  SURVIVAL_INTERVAL_MS,
  SURVIVAL_MAX_PLAYERS,
  SURVIVAL_MIN_PLAYERS,
} from './constants.ts'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`환경변수 ${name}가 필요합니다`)
  return value
}

function optional(name: string, fallback: string): string {
  return process.env[name] || fallback
}

export type Config = {
  port: number
  apiBaseUrl: string
  redisUrl: string
  serviceToken: string
  allowedOrigins: string[]
  badwordApiUrl: string | null
  badwordThreshold: number
  spawnX: number
  spawnY: number
  survivalMinPlayers: number
  survivalTimeOffsetMs: number
}

function numeric(name: string, fallback: string, min: number, max: number): number {
  const value = Number(optional(name, fallback))
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`환경변수 ${name}는 ${min}~${max} 사이의 숫자여야 합니다`)
  }
  return value
}

export function loadConfig(): Config {
  return {
    port: numeric('PORT', '2567', 1, 65535),
    apiBaseUrl: optional('API_BASE_URL', 'http://localhost:8000').replace(/\/+$/, ''),
    redisUrl: optional('REDIS_URL', 'redis://localhost:6379'),
    serviceToken: required('REALTIME_SERVICE_TOKEN'),
    allowedOrigins: required('ALLOWED_ORIGINS')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    badwordApiUrl: optional('BADWORD_API_URL', '').replace(/\/+$/, '') || null,
    badwordThreshold: numeric('BADWORD_THRESHOLD', String(BADWORD_THRESHOLD_DEFAULT), 0, 1),
    spawnX: numeric('SPAWN_X', '840', 0, MAP_WIDTH),
    spawnY: numeric('SPAWN_Y', '840', 0, MAP_HEIGHT),
    survivalMinPlayers: numeric('SURVIVAL_MIN_PLAYERS', String(SURVIVAL_MIN_PLAYERS), 1, SURVIVAL_MAX_PLAYERS),
    survivalTimeOffsetMs: numeric('SURVIVAL_TIME_OFFSET_MS', '0', 0, SURVIVAL_INTERVAL_MS),
  }
}
