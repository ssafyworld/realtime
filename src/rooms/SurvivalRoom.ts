import { ClientState, matchMaker, Room, ServerError, type AuthContext, type Client } from '@colyseus/core'

import type { ApiClient, Presence } from '../api/apiClient.ts'
import {
  MAX_MESSAGES_PER_SECOND,
  MSG_ATTACK,
  MSG_CORRECTION,
  MSG_HIT,
  MSG_MOVE,
  MSG_ROBBED,
  MSG_SERVER_TIME,
  MSG_STEAL,
  MSG_STEAL_FAILED,
  MSG_STEAL_SUCCESS,
  MSG_SURVIVAL_CANCELLED,
  MSG_SURVIVAL_ENDED,
  PATCH_RATE_MS,
  REJECT_DUPLICATE,
  REJECT_LEFT,
  REJECT_NOT_INVITED,
  REJECT_SURVIVAL_CLOSED,
  SURVIVAL_HEARTS,
  SURVIVAL_REVIVE_HEARTS,
  USER_LOCK_RENEW_MS,
  USER_LOCK_TTL_SECONDS,
} from '../constants.ts'
import { toExpression } from '../expression/expression.ts'
import type { PhaseWindow } from '../gameTime/gameTime.ts'
import { createMoveBudget, type MoveBudget } from '../movement/moveBudget.ts'
import { parseMove } from '../movement/moveMessage.ts'
import { movePlayer } from '../movement/movePlayer.ts'
import { createMotionSample, type MotionSample } from '../movement/velocity.ts'
import type { Arena } from '../survival/collision.ts'
import { attackTarget, robTarget } from '../survival/combat.ts'
import { knockedBack } from '../survival/knockback.ts'
import type { MatchRecord } from '../survival/matchRecord.ts'
import type { SurvivalRules } from '../survival/rules.ts'
import type { MatchSlot } from '../survival/schedule.ts'
import { FORBIDDEN, identify, loadProfile, toUnavailableError } from './authenticate.ts'
import { FighterState, SurvivalState } from './schema/SurvivalState.ts'
import { colorsOf } from './schema/WorldState.ts'
import { keepGameTime } from './keepGameTime.ts'
import { createUserLock, type UserLock } from './userLock.ts'

export type SurvivalRoomDeps = {
  api: ApiClient
  record: MatchRecord
  arena: Arena
  rules: SurvivalRules
  phase: (now: number) => PhaseWindow
  schedule: (now: number) => MatchSlot
  allowedOrigins: readonly string[]
}

type AuthData = { userId: number; presence: Presence & { nickname: string } }

type Timer = { clear(): void }

type Session = {
  userId: number
  budget: MoveBudget
  motion: MotionSample
  lastAttackAt: number
  knockSeq: number
  steal?: Timer
  revive?: Timer
}

export function createSurvivalRoom(deps: SurvivalRoomDeps) {
  function openMatch(match: unknown): MatchSlot {
    const now = Date.now()
    const current = deps.schedule(now)
    if (current.startedAt !== match || now >= current.startedAt + deps.rules.joinWindowMs) {
      throw new ServerError(FORBIDDEN, REJECT_SURVIVAL_CLOSED)
    }
    return current
  }

  return class SurvivalRoom extends Room<{ state: SurvivalState }> {
    maxClients = deps.rules.maxPlayers
    patchRate = PATCH_RATE_MS
    maxMessagesPerSecond = MAX_MESSAGES_PER_SECOND
    state = new SurvivalState()

    private readonly sessions = new Map<string, Session>()
    private userLock!: UserLock
    private match = 0
    private ending = false
    private shuttingDown = false

    static async onAuth(_token: string, options: { match?: unknown }, context: AuthContext): Promise<AuthData> {
      const userId = await identify(deps.api, deps.allowedOrigins, context)
      const match = openMatch(options?.match).startedAt
      if (!(await deps.record.isInvited(match, userId))) throw new ServerError(FORBIDDEN, REJECT_NOT_INVITED)
      if (await deps.record.hasLeft(match, userId)) throw new ServerError(FORBIDDEN, REJECT_LEFT)
      return { userId, presence: await loadProfile(deps.api, userId) }
    }

    onCreate(options: { match?: unknown }) {
      const current = openMatch(options?.match)
      this.match = current.startedAt
      this.roomId = `survival-${this.match}`
      this.state.phase = 'waiting'
      this.state.fightStartsAt = this.match + deps.rules.joinWindowMs
      this.state.matchEndsAt = current.endsAt
      keepGameTime(this.clock, this.state, deps.phase)

      this.userLock = createUserLock(this.presence, USER_LOCK_TTL_SECONDS)
      this.clock.setInterval(() => this.renewMarks(), USER_LOCK_RENEW_MS)
      this.clock.setTimeout(() => this.startFight(), Math.max(this.state.fightStartsAt - Date.now(), 1))
      this.clock.setTimeout(
        () => this.finish(MSG_SURVIVAL_ENDED),
        Math.max(this.state.matchEndsAt - Date.now(), 1),
      )
      this.onMessage(MSG_MOVE, (client, message) => this.handleMove(client, message))
      this.onMessage(MSG_ATTACK, (client) => this.handleAttack(client))
      this.onMessage(MSG_STEAL, (client) => this.handleSteal(client))
    }

    async onJoin(client: Client, _options: unknown, auth: AuthData) {
      const holder = { roomId: this.roomId, sessionId: client.sessionId, dropped: false }
      const acquired = await this.userLock.acquire(auth.userId, holder, async (current) => {
        await matchMaker.remoteRoomCall(current.roomId, 'evictDropped', [current.sessionId])
      })
      if (!acquired) throw new ServerError(FORBIDDEN, REJECT_DUPLICATE)

      try {
        if (await deps.record.hasLeft(this.match, auth.userId)) {
          throw new ServerError(FORBIDDEN, REJECT_LEFT)
        }
        await deps.record.markInSurvival(auth.userId)
        await deps.api.stopStudy(auth.userId)
        if (this.ending || this.shuttingDown || client.state === ClientState.LEAVING) {
          throw new ServerError(FORBIDDEN, REJECT_SURVIVAL_CLOSED)
        }
      } catch (error) {
        await deps.record.clearInSurvival(auth.userId).catch(() => undefined)
        await this.userLock.release(auth.userId, client.sessionId).catch(() => undefined)
        throw error instanceof ServerError ? error : toUnavailableError(error)
      }

      const { presence } = auth
      const spawn = deps.arena.randomSpawn()
      const player = new FighterState()
      player.nickname = presence.nickname
      player.colors = colorsOf(presence.avatar_colors)
      player.expression = toExpression(presence.expression)
      player.hat = presence.equipment.hat ?? ''
      player.glasses = presence.equipment.glasses ?? ''
      player.top = presence.equipment.top ?? ''
      player.weapon = presence.equipment.weapon ?? ''
      player.x = spawn.x
      player.y = spawn.y
      player.vx = 0
      player.vy = 0
      player.facing = 'right'
      player.moving = false
      player.hearts = SURVIVAL_HEARTS
      player.stunnedUntil = 0
      player.stealTarget = ''
      player.stealEndsAt = 0
      player.attackSeq = 0
      this.state.players.set(client.sessionId, player)
      this.sessions.set(client.sessionId, {
        userId: auth.userId,
        budget: createMoveBudget(Date.now()),
        motion: createMotionSample(spawn.x, spawn.y, Date.now()),
        lastAttackAt: 0,
        knockSeq: 0,
      })
      client.send(MSG_SERVER_TIME, { now: Date.now() })
    }

    async onLeave(client: Client) {
      const session = this.sessions.get(client.sessionId)
      if (!session) return
      const abandoned = !this.ending && !this.shuttingDown
      const fighting = this.state.phase === 'fighting'
      this.cancelSteal(client.sessionId)
      this.cancelStealsOn(client.sessionId)
      session.revive?.clear()
      this.sessions.delete(client.sessionId)
      this.state.players.delete(client.sessionId)

      if (abandoned) {
        await deps.record
          .markLeft(this.match, session.userId)
          .catch((error) => console.error('서바이벌 퇴장 기록 실패', session.userId, error))
        if (fighting) {
          await deps.api
            .forfeit(session.userId)
            .catch((error) => console.error('서바이벌 이탈 차감 실패', session.userId, error))
        }
      }
      await deps.record.clearInSurvival(session.userId).catch(() => undefined)
      await this.userLock.release(session.userId, client.sessionId).catch(() => undefined)
    }

    onBeforeShutdown() {
      this.shuttingDown = true
      super.onBeforeShutdown()
    }

    evictDropped() {}

    private startFight() {
      if (this.state.players.size < deps.rules.minPlayers) {
        this.finish(MSG_SURVIVAL_CANCELLED)
        return
      }
      this.state.phase = 'fighting'
    }

    private finish(message: string) {
      if (this.ending) return
      this.ending = true
      this.state.phase = 'ended'
      for (const sessionId of this.sessions.keys()) this.cancelSteal(sessionId)
      this.broadcast(message)
      void this.disconnect()
    }

    private renewMarks() {
      for (const session of this.sessions.values()) {
        void this.userLock.renew(session.userId).catch(() => undefined)
        void deps.record.markInSurvival(session.userId).catch(() => undefined)
      }
    }

    private actor(sessionId: string) {
      const session = this.sessions.get(sessionId)
      const player = this.state.players.get(sessionId)
      return session && player ? { session, player } : null
    }

    private handleMove(client: Client, message: unknown) {
      const actor = this.actor(client.sessionId)
      const parsed = parseMove(message)
      if (!actor || !parsed) return
      const { session, player } = actor
      if (((message as { knockSeq?: unknown }).knockSeq ?? 0) !== session.knockSeq) return
      const { x, y } = player
      if (player.stunnedUntil > 0) {
        if (parsed.x !== x || parsed.y !== y) client.send(MSG_CORRECTION, { x, y })
        return
      }
      const correction = movePlayer(session, player, parsed, Date.now(), (from, to) => deps.arena.canMove(from, to))
      if (correction) {
        client.send(MSG_CORRECTION, correction)
        return
      }
      if (player.x !== x || player.y !== y) this.cancelSteal(client.sessionId)
    }

    private handleAttack(client: Client) {
      const actor = this.actor(client.sessionId)
      if (!actor || this.state.phase !== 'fighting') return
      const { session, player } = actor
      const now = Date.now()
      if (player.stunnedUntil > 0 || now - session.lastAttackAt < deps.rules.cooldownMs) return
      session.lastAttackAt = now
      player.attackSeq += 1
      this.cancelSteal(client.sessionId)
      const target = attackTarget(client.sessionId, player, this.state.players.entries(), deps.arena)
      if (target) this.hit(target, client.sessionId, player.facing === 'left' ? -1 : 1)
    }

    private hit(sessionId: string, attackerId: string, direction: 1 | -1) {
      const actor = this.actor(sessionId)
      if (!actor) return
      const { session, player } = actor
      this.cancelSteal(sessionId)
      player.hearts -= 1
      this.knockBack(sessionId, attackerId, direction)
      if (player.hearts > 0) return
      player.stunnedUntil = Date.now() + deps.rules.stunMs
      session.revive = this.clock.setTimeout(() => {
        this.cancelStealsOn(sessionId)
        player.hearts = SURVIVAL_REVIVE_HEARTS
        player.stunnedUntil = 0
      }, deps.rules.stunMs)
    }

    private knockBack(sessionId: string, attackerId: string, direction: 1 | -1) {
      const actor = this.actor(sessionId)
      if (!actor) return
      const { session, player } = actor
      const { x, y } = knockedBack(player, direction, deps.arena)
      player.x = x
      player.y = y
      player.vx = 0
      player.vy = 0
      player.moving = false
      session.motion = createMotionSample(x, y, Date.now())
      session.knockSeq += 1
      this.broadcast(
        MSG_HIT,
        { attacker: attackerId, target: sessionId, x, y, knockSeq: session.knockSeq },
        { afterNextPatch: true },
      )
    }

    private handleSteal(client: Client) {
      const actor = this.actor(client.sessionId)
      if (!actor || this.state.phase !== 'fighting') return
      const { session, player } = actor
      if (player.stunnedUntil > 0 || player.stealTarget) return
      const targetId = robTarget(client.sessionId, player, this.state.players.entries(), deps.arena)
      if (!targetId) return
      player.stealTarget = targetId
      player.stealEndsAt = Date.now() + deps.rules.stealMs
      session.steal = this.clock.setTimeout(() => void this.completeSteal(client.sessionId), deps.rules.stealMs)
    }

    private async completeSteal(thiefId: string) {
      const thief = this.actor(thiefId)
      if (!thief) return
      const victimId = thief.player.stealTarget
      const victim = this.actor(victimId)
      this.cancelSteal(thiefId)
      if (!victim) return
      const thiefName = thief.player.nickname
      const victimName = victim.player.nickname
      try {
        const result = await deps.api.steal(thief.session.userId, victim.session.userId)
        const amountMs = result.amount_ms
        this.clients.getById(thiefId)?.send(MSG_STEAL_SUCCESS, { amountMs, nickname: victimName, balance: result.thief })
        this.clients.getById(victimId)?.send(MSG_ROBBED, { amountMs, nickname: thiefName, balance: result.victim })
      } catch (error) {
        console.error('시간 뺏기 저장 실패', thief.session.userId, victim.session.userId, error)
        this.clients.getById(thiefId)?.send(MSG_STEAL_FAILED)
      }
    }

    private cancelSteal(sessionId: string) {
      const actor = this.actor(sessionId)
      if (!actor) return
      actor.session.steal?.clear()
      actor.session.steal = undefined
      actor.player.stealTarget = ''
      actor.player.stealEndsAt = 0
    }

    private cancelStealsOn(victimId: string) {
      for (const [sessionId, player] of this.state.players.entries()) {
        if (player.stealTarget === victimId) this.cancelSteal(sessionId)
      }
    }
  }
}
