import { describe, expect, it } from 'vitest'

import { createRedisChatHistory, type ChatEntry } from '../src/chat/chatHistory.ts'
import { CHAT_HISTORY_MAX } from '../src/constants.ts'

function fakeRedis(list: string[] = [], failure: Error | null = null) {
  const redis = {
    multi() {
      const ops: Array<() => void> = []
      const chain = {
        lpush(_key: string, value: string) {
          ops.push(() => list.unshift(value))
          return chain
        },
        ltrim(_key: string, start: number, stop: number) {
          ops.push(() => list.splice(0, list.length, ...list.slice(start, stop + 1)))
          return chain
        },
        async exec() {
          if (failure) return ops.map(() => [failure, null])
          for (const op of ops) op()
          return ops.map(() => [null, 'OK'])
        },
      }
      return chain
    },
    async lrange(_key: string, start: number, stop: number) {
      return list.slice(start, stop + 1)
    },
  }
  return redis as unknown as Parameters<typeof createRedisChatHistory>[0]
}

const entry = (n: number): ChatEntry => ({ id: `id${n}`, sessionId: 's', nickname: 'n', text: `m${n}`, at: n })

describe('Redis 채팅 내역', () => {
  it('최근 50개만 오래된 순으로 돌려준다', async () => {
    const list: string[] = []
    const history = createRedisChatHistory(fakeRedis(list))
    for (let i = 0; i < CHAT_HISTORY_MAX + 5; i++) await history.append(1, entry(i))
    const recent = await history.recent(1)
    expect(list).toHaveLength(CHAT_HISTORY_MAX)
    expect(recent[0]!.id).toBe('id5')
    expect(recent.at(-1)!.id).toBe(`id${CHAT_HISTORY_MAX + 4}`)
  })

  it('깨진 항목은 버린다', async () => {
    const history = createRedisChatHistory(fakeRedis(['{', 'null', '{"id":1}', JSON.stringify(entry(1))]))
    expect(await history.recent(1)).toEqual([entry(1)])
  })

  it('트랜잭션 안의 명령이 실패하면 에러를 던진다', async () => {
    const history = createRedisChatHistory(fakeRedis([], new Error('WRONGTYPE')))
    await expect(history.append(1, entry(1))).rejects.toThrow('WRONGTYPE')
  })
})
