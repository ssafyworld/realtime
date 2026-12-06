import type { Presence } from '@colyseus/core'

export type Holder = { roomId: string; sessionId: string; dropped: boolean }

export type UserLock = {
  acquire(userId: number, holder: Holder, evict: (current: Holder) => Promise<void>): Promise<boolean>
  setDropped(userId: number, holder: Holder): Promise<void>
  renew(userId: number): Promise<void>
  release(userId: number, sessionId: string): Promise<void>
}

const lockKey = (userId: number) => `world:user-lock:${userId}`
const holderKey = (userId: number) => `world:user-holder:${userId}`

function parseHolder(raw: unknown): Holder | null {
  if (typeof raw !== 'string') return null
  try {
    const value = JSON.parse(raw) as Partial<Holder>
    if (typeof value.roomId !== 'string' || typeof value.sessionId !== 'string') return null
    return { roomId: value.roomId, sessionId: value.sessionId, dropped: value.dropped === true }
  } catch {
    return null
  }
}

export function createUserLock(presence: Presence, ttlSeconds: number): UserLock {
  const readHolder = async (userId: number) => parseHolder(await presence.get(holderKey(userId)))

  const writeHolder = async (userId: number, holder: Holder) => {
    await presence.setex(holderKey(userId), JSON.stringify(holder), ttlSeconds)
  }

  return {
    async acquire(userId, holder, evict) {
      for (let attempt = 0; attempt < 2; attempt++) {
        const count = await presence.incr(lockKey(userId))
        if (count === 1) {
          await presence.expire(lockKey(userId), ttlSeconds)
          await writeHolder(userId, holder)
          return true
        }
        const current = await readHolder(userId)
        if (!current?.dropped) return false
        try {
          await evict(current)
        } catch {
          return false
        }
      }
      return false
    },

    async setDropped(userId, holder) {
      const current = await readHolder(userId)
      if (current?.sessionId !== holder.sessionId) return
      await writeHolder(userId, holder)
      await presence.expire(lockKey(userId), ttlSeconds)
    },

    async renew(userId) {
      await presence.expire(lockKey(userId), ttlSeconds)
      await presence.expire(holderKey(userId), ttlSeconds)
    },

    async release(userId, sessionId) {
      const current = await readHolder(userId)
      if (current?.sessionId !== sessionId) return
      await presence.del(holderKey(userId))
      await presence.del(lockKey(userId))
    },
  }
}
