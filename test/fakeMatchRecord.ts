import type { MatchRecord } from '../src/survival/matchRecord.ts'

export function fakeMatchRecord() {
  const invited = new Set<string>()
  const left = new Set<string>()
  const inSurvival = new Set<number>()
  const record: MatchRecord = {
    async invite(match, userId, max) {
      if (invited.has(`${match}:${userId}`)) return true
      if (Array.from(invited).filter((key) => key.startsWith(`${match}:`)).length >= max) return false
      invited.add(`${match}:${userId}`)
      return true
    },
    async withdraw(match, userId) {
      invited.delete(`${match}:${userId}`)
    },
    async isInvited(match, userId) {
      return invited.has(`${match}:${userId}`)
    },
    async countInvited(match) {
      return Array.from(invited).filter((key) => key.startsWith(`${match}:`)).length
    },
    async hasLeft(match, userId) {
      return left.has(`${match}:${userId}`)
    },
    async markLeft(match, userId) {
      left.add(`${match}:${userId}`)
    },
    async markInSurvival(userId) {
      inSurvival.add(userId)
    },
    async clearInSurvival(userId) {
      inSurvival.delete(userId)
    },
    async isInSurvival(userId) {
      return inSurvival.has(userId)
    },
  }
  return Object.assign(record, { invited, left, inSurvival })
}
