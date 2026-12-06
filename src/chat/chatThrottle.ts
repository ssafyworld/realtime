import { CHAT_LIMIT_COUNT, CHAT_LIMIT_WINDOW_MS } from '../constants.ts'

export function allowChat(timestamps: number[], now: number): boolean {
  while (timestamps.length > 0 && now - timestamps[0]! >= CHAT_LIMIT_WINDOW_MS) {
    timestamps.shift()
  }
  if (timestamps.length >= CHAT_LIMIT_COUNT) return false
  timestamps.push(now)
  return true
}
