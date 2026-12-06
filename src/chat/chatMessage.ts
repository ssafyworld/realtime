import { CHAT_MAX_LENGTH } from '../constants.ts'

export type ChatParseResult = { ok: true; text: string } | { ok: false; reason: 'invalid' | 'empty' | 'too-long' }

export function parseChat(message: unknown): ChatParseResult {
  if (typeof message !== 'object' || message === null) return { ok: false, reason: 'invalid' }
  const raw = (message as { text?: unknown }).text
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid' }
  const text = raw
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[\p{Cf}\p{Cs}\p{Co}\p{Cn}]/gu, '')
    .trim()
  if (text.length === 0) return { ok: false, reason: 'empty' }
  if (Array.from(text).length > CHAT_MAX_LENGTH) return { ok: false, reason: 'too-long' }
  return { ok: true, text }
}
