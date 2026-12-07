import { describe, expect, it } from 'vitest'

import { CHANNEL_MAX } from '../src/constants.ts'
import { createRedisChannelLock } from '../src/rooms/channelLock.ts'

function fakeRedis(keys = new Map<string, string>()) {
  const redis = {
    async set(key: string, value: string) {
      if (keys.has(key)) return null
      keys.set(key, value)
      return 'OK'
    },
  }
  return redis as unknown as Parameters<typeof createRedisChannelLock>[0]
}

describe('Redis 채널 점유', () => {
  it('비어 있는 가장 낮은 번호를 가져간다', async () => {
    const keys = new Map([['world:channel:1', 'a']])
    const lock = createRedisChannelLock(fakeRedis(keys), 60)
    expect(await lock.claim('b')).toBe(2)
    keys.delete('world:channel:1')
    expect(await lock.claim('c')).toBe(1)
  })

  it('빈 번호가 없으면 에러를 던진다', async () => {
    const keys = new Map(Array.from({ length: CHANNEL_MAX }, (_, i) => [`world:channel:${i + 1}`, 'x']))
    await expect(createRedisChannelLock(fakeRedis(keys), 60).claim('y')).rejects.toThrow()
  })
})
