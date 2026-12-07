import type { Redis } from 'ioredis'

import { CHAT_HISTORY_KEY, CHAT_HISTORY_MAX } from '../constants.ts'

export type ChatEntry = {
  id: string
  sessionId: string
  nickname: string
  text: string
  at: number
}

export type ChatHistory = {
  append(channel: number, entry: ChatEntry): Promise<void>
  recent(channel: number): Promise<ChatEntry[]>
}

const historyKey = (channel: number) => `${CHAT_HISTORY_KEY}:${channel}`

function parseEntry(raw: string): ChatEntry | null {
  try {
    const value = JSON.parse(raw) as Partial<ChatEntry> | null
    if (
      typeof value?.id !== 'string' ||
      typeof value.sessionId !== 'string' ||
      typeof value.nickname !== 'string' ||
      typeof value.text !== 'string' ||
      typeof value.at !== 'number'
    ) {
      return null
    }
    return { id: value.id, sessionId: value.sessionId, nickname: value.nickname, text: value.text, at: value.at }
  } catch {
    return null
  }
}

export function createRedisChatHistory(redis: Pick<Redis, 'multi' | 'lrange'>): ChatHistory {
  return {
    async append(channel, entry) {
      const key = historyKey(channel)
      const results = await redis
        .multi()
        .lpush(key, JSON.stringify(entry))
        .ltrim(key, 0, CHAT_HISTORY_MAX - 1)
        .exec()
      const failed = results?.find(([error]) => error)
      if (!results || failed) throw failed?.[0] ?? new Error('채팅 저장이 취소됐습니다')
    },
    async recent(channel) {
      const raw = await redis.lrange(historyKey(channel), 0, CHAT_HISTORY_MAX - 1)
      return raw
        .map(parseEntry)
        .filter((entry) => entry !== null)
        .reverse()
    },
  }
}
