import type { Redis } from 'ioredis'

import { CHANNEL_MAX } from '../constants.ts'

export type ChannelLock = {
  claim(owner: string): Promise<number>
  renew(channel: number, owner: string): Promise<boolean>
  release(channel: number, owner: string): Promise<void>
}

const channelKey = (channel: number) => `world:channel:${channel}`

const RENEW_SCRIPT = `
local current = redis.call('get', KEYS[1])
if current == false then
  redis.call('set', KEYS[1], ARGV[1], 'EX', ARGV[2])
  return 1
end
if current == ARGV[1] then
  return redis.call('expire', KEYS[1], ARGV[2])
end
return 0
`

const RELEASE_SCRIPT = `
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
end
return 0
`

export function createRedisChannelLock(redis: Pick<Redis, 'set' | 'eval'>, ttlSeconds: number): ChannelLock {
  return {
    async claim(owner) {
      for (let channel = 1; channel <= CHANNEL_MAX; channel++) {
        if ((await redis.set(channelKey(channel), owner, 'EX', ttlSeconds, 'NX')) === 'OK') return channel
      }
      throw new Error('빈 채널이 없습니다')
    },
    async renew(channel, owner) {
      return (await redis.eval(RENEW_SCRIPT, 1, channelKey(channel), owner, ttlSeconds)) === 1
    },
    async release(channel, owner) {
      await redis.eval(RELEASE_SCRIPT, 1, channelKey(channel), owner)
    },
  }
}
