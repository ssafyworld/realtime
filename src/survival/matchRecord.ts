import type { Redis } from 'ioredis'

import { MATCH_RECORD_TTL_SECONDS, SURVIVAL_MARK_TTL_SECONDS } from '../constants.ts'

export type MatchRecord = {
  invite(match: number, userId: number, max: number): Promise<boolean>
  withdraw(match: number, userId: number): Promise<void>
  isInvited(match: number, userId: number): Promise<boolean>
  countInvited(match: number): Promise<number>
  hasLeft(match: number, userId: number): Promise<boolean>
  markLeft(match: number, userId: number): Promise<void>
  markInSurvival(userId: number): Promise<void>
  clearInSurvival(userId: number): Promise<void>
  isInSurvival(userId: number): Promise<boolean>
}

const invitedKey = (match: number) => `survival:${match}:invited`
const leftKey = (match: number) => `survival:${match}:left`
const userKey = (userId: number) => `survival:user:${userId}`

const INVITE_SCRIPT = `
if redis.call('sismember', KEYS[1], ARGV[1]) == 1 then return 1 end
if redis.call('scard', KEYS[1]) >= tonumber(ARGV[2]) then return 0 end
redis.call('sadd', KEYS[1], ARGV[1])
redis.call('expire', KEYS[1], ARGV[3])
return 1
`

export function createRedisMatchRecord(redis: Redis): MatchRecord {
  return {
    async invite(match, userId, max) {
      return (await redis.eval(INVITE_SCRIPT, 1, invitedKey(match), userId, max, MATCH_RECORD_TTL_SECONDS)) === 1
    },
    async withdraw(match, userId) {
      await redis.srem(invitedKey(match), userId)
    },
    async isInvited(match, userId) {
      return (await redis.sismember(invitedKey(match), userId)) === 1
    },
    async countInvited(match) {
      return redis.scard(invitedKey(match))
    },
    async hasLeft(match, userId) {
      return (await redis.sismember(leftKey(match), userId)) === 1
    },
    async markLeft(match, userId) {
      await redis.multi().sadd(leftKey(match), userId).expire(leftKey(match), MATCH_RECORD_TTL_SECONDS).exec()
    },
    async markInSurvival(userId) {
      await redis.set(userKey(userId), '1', 'EX', SURVIVAL_MARK_TTL_SECONDS)
    },
    async clearInSurvival(userId) {
      await redis.del(userKey(userId))
    },
    async isInSurvival(userId) {
      return (await redis.exists(userKey(userId))) === 1
    },
  }
}
