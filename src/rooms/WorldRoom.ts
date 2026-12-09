import { randomUUID } from 'node:crypto'

import { matchMaker, Room, ServerError, type AuthContext, type Client } from '@colyseus/core'

import type { ApiClient, Presence } from '../api/apiClient.ts'
import type { PhaseWindow } from '../gameTime/gameTime.ts'
import type { MatchRecord } from '../survival/matchRecord.ts'
import type { MatchSlot } from '../survival/schedule.ts'
import type { SurvivalRules } from '../survival/rules.ts'
import { allowChat } from '../chat/chatThrottle.ts'
import { parseChat } from '../chat/chatMessage.ts'
import { passThroughFilter, type ChatFilter } from '../chat/chatFilter.ts'
import type { ChatEntry, ChatHistory } from '../chat/chatHistory.ts'
import type { ChannelLock } from './channelLock.ts'
import { withTimeout } from '../chat/withTimeout.ts'
import {
  CHAT_SAVE_TIMEOUT_MS,
  MAX_CLIENTS,
  MAX_MESSAGES_PER_SECOND,
  MSG_CHAT,
  MSG_CHAT_HISTORY,
  MSG_CHAT_REJECTED,
  MSG_CORRECTION,
  MSG_MOVE,
  MSG_PRESENCE_REFRESH,
  MSG_SERVER_TIME,
  MSG_STUDY_SYNC,
  MSG_SURVIVAL_ACCEPT,
  MSG_SURVIVAL_ACCEPTED,
  MSG_SURVIVAL_GO,
  MSG_SURVIVAL_DECLINE,
  SURVIVAL_JOINED_CHANNEL,
  MSG_SURVIVAL_INVITE,
  MSG_SURVIVAL_REJECTED,
  PATCH_RATE_MS,
  PRESENCE_REFRESH_MIN_INTERVAL_MS,
  RECONNECT_SECONDS,
  REJECT_DUPLICATE,
  CHANNEL_LOCK_RENEW_MS,
  USER_LOCK_RENEW_MS,
  USER_LOCK_TTL_SECONDS,
} from '../constants.ts'
import { createMoveBudget, type MoveBudget, type Point } from '../movement/moveBudget.ts'
import { toExpression } from '../expression/expression.ts'
import { parseMove } from '../movement/moveMessage.ts'
import { movePlayer } from '../movement/movePlayer.ts'
import { createMotionSample, type MotionSample } from '../movement/velocity.ts'
import { FORBIDDEN, identify, loadProfile } from './authenticate.ts'
import { keepGameTime } from './keepGameTime.ts'
import { PlayerState, WorldState, colorsOf } from './schema/WorldState.ts'
import { createUserLock, type UserLock } from './userLock.ts'

export type WorldRoomDeps = {
  api: ApiClient
  chatHistory: ChatHistory
  chatFilter?: ChatFilter
  channelLock: ChannelLock
  spawn: Point
  allowedOrigins: readonly string[]
  record: MatchRecord
  rules: SurvivalRules
  phase: (now: number) => PhaseWindow
  schedule: (now: number) => MatchSlot
}

type AuthData = {
  userId: number
  nickname: string
  colors: string[] | null
  expression: string
  equipment: Presence['equipment']
  studying: boolean
  studyStartedAt: number
}

type Session = {
  userId: number
  budget: MoveBudget
  motion: MotionSample
  chatTimestamps: number[]
  lastRefreshAt: number
  refreshing: boolean
  refreshQueued: boolean
  refreshScheduled: boolean
  reconnection?: ReturnType<Room['allowReconnection']>
}

function wear(player: PlayerState, equipment: Presence['equipment']) {
  player.hat = equipment.hat ?? ''
  player.glasses = equipment.glasses ?? ''
  player.top = equipment.top ?? ''
}

export function createWorldRoom(deps: WorldRoomDeps) {
  const pendingStops = new Map<number, Promise<void>>()

  function stopStudy(userId: number) {
    const stop: Promise<void> = deps.api
      .stopStudy(userId)
      .then(
        () => undefined,
        (error) => console.error('공부 자동 종료 실패', userId, error),
      )
      .finally(() => {
        if (pendingStops.get(userId) === stop) pendingStops.delete(userId)
      })
    pendingStops.set(userId, stop)
  }

  return class WorldRoom extends Room<{ state: WorldState }> {
    maxClients = MAX_CLIENTS
    patchRate = PATCH_RATE_MS
    maxMessagesPerSecond = MAX_MESSAGES_PER_SECOND
    state = new WorldState()

    private readonly sessions = new Map<string, Session>()
    private userLock!: UserLock
    private chatQueue: Promise<void> = Promise.resolve()
    private channel = 0

    static async onAuth(_token: string, _options: unknown, context: AuthContext): Promise<AuthData> {
      const userId = await identify(deps.api, deps.allowedOrigins, context)
      const presence = await loadProfile(deps.api, userId)

      return {
        userId,
        nickname: presence.nickname,
        colors: presence.avatar_colors,
        expression: toExpression(presence.expression),
        equipment: presence.equipment,
        studying: presence.studying,
        studyStartedAt: presence.study_started_at ?? 0,
      }
    }

    async onCreate() {
      this.userLock = createUserLock(this.presence, USER_LOCK_TTL_SECONDS)
      this.clock.setInterval(() => this.renewLocks(), USER_LOCK_RENEW_MS)
      keepGameTime(this.clock, this.state, deps.phase)
      await this.presence.subscribe(SURVIVAL_JOINED_CHANNEL, this.refreshJoined)
      this.syncSurvival()
      this.onMessage(MSG_MOVE, (client, message) => this.handleMove(client, message))
      this.onMessage(MSG_CHAT, (client, message) => this.handleChat(client, message))
      this.onMessage(MSG_PRESENCE_REFRESH, (client) => this.requestPresenceRefresh(client.sessionId))
      this.onMessage(MSG_SURVIVAL_ACCEPT, (client) => this.acceptSurvival(client))
      this.onMessage(MSG_SURVIVAL_DECLINE, (client) => this.declineSurvival(client))
      this.channel = await deps.channelLock.claim(this.roomId)
      this.clock.setInterval(() => void this.renewChannel(), CHANNEL_LOCK_RENEW_MS)
    }

    async onJoin(client: Client, _options: unknown, auth: AuthData) {
      const holder = { roomId: this.roomId, sessionId: client.sessionId, dropped: false }
      const acquired = await this.userLock.acquire(auth.userId, holder, async (current) => {
        await matchMaker.remoteRoomCall(current.roomId, 'evictDropped', [current.sessionId])
      })
      if (!acquired) throw new ServerError(FORBIDDEN, REJECT_DUPLICATE)

      const player = new PlayerState()
      player.nickname = auth.nickname
      player.colors = colorsOf(auth.colors)
      player.x = deps.spawn.x
      player.y = deps.spawn.y
      player.vx = 0
      player.vy = 0
      player.facing = 'right'
      player.moving = false
      player.studying = auth.studying
      player.studyStartedAt = auth.studyStartedAt
      player.expression = auth.expression
      wear(player, auth.equipment)
      this.state.players.set(client.sessionId, player)

      this.sessions.set(client.sessionId, {
        userId: auth.userId,
        budget: createMoveBudget(Date.now()),
        motion: createMotionSample(deps.spawn.x, deps.spawn.y, Date.now()),
        chatTimestamps: [],
        lastRefreshAt: 0,
        refreshing: false,
        refreshQueued: false,
        refreshScheduled: false,
      })
      client.send(MSG_SERVER_TIME, { now: Date.now() })
      void this.sendChatHistory(client)
      void this.syncStudy(client)
      void this.offerSurvival(client)
    }

    onReconnect(client: Client) {
      client.send(MSG_SERVER_TIME, { now: Date.now() })
      void this.sendChatHistory(client)
      void this.syncStudy(client)
      void this.offerSurvival(client)
    }

    async onDrop(client: Client) {
      const session = this.sessions.get(client.sessionId)
      const player = this.state.players.get(client.sessionId)
      if (player) player.moving = false
      if (!session) return
      const holder = { roomId: this.roomId, sessionId: client.sessionId, dropped: true }
      session.reconnection = this.allowReconnection(client, RECONNECT_SECONDS)
      stopStudy(session.userId)
      await this.userLock.setDropped(session.userId, holder).catch(() => undefined)
      try {
        await session.reconnection
      } catch {
        return
      }
      session.reconnection = undefined
      await this.userLock.setDropped(session.userId, { ...holder, dropped: false }).catch(() => undefined)
    }

    async onLeave(client: Client) {
      const session = this.sessions.get(client.sessionId)
      if (session) await this.userLock.release(session.userId, client.sessionId).catch(() => undefined)
      this.sessions.delete(client.sessionId)
      this.state.players.delete(client.sessionId)
    }

    async onDispose() {
      await this.presence.unsubscribe(SURVIVAL_JOINED_CHANNEL, this.refreshJoined)
      const releases = Array.from(this.sessions, ([sessionId, session]) =>
        this.userLock.release(session.userId, sessionId).catch(() => undefined),
      )
      if (this.channel) releases.push(deps.channelLock.release(this.channel, this.roomId).catch(() => undefined))
      await Promise.all(releases)
    }

    async evictDropped(sessionId: string) {
      const session = this.sessions.get(sessionId)
      if (!session?.reconnection) return
      session.reconnection.reject()
      await this.userLock.release(session.userId, sessionId)
    }

    private async syncStudy(client: Client) {
      const session = this.sessions.get(client.sessionId)
      if (!session) return
      await pendingStops.get(session.userId)
      client.send(MSG_STUDY_SYNC)
      this.requestPresenceRefresh(client.sessionId)
    }

    private syncSurvival() {
      const now = Date.now()
      const { nextStartsAt } = deps.schedule(now)
      const changed = this.state.survivalStartsAt !== nextStartsAt
      this.state.survivalStartsAt = nextStartsAt
      this.clock.setTimeout(() => this.syncSurvival(), Math.max(nextStartsAt - now, 1))
      if (!changed) return
      this.state.survivalJoined = 0
      this.refreshJoined()
      for (const client of this.clients) void this.offerSurvival(client)
    }

    private readonly refreshJoined = () => {
      const match = this.state.survivalStartsAt
      deps.record
        .countInvited(match)
        .then((count) => {
          if (match === this.state.survivalStartsAt) this.state.survivalJoined = count
        })
        .catch((error) => console.error('서바이벌 참가 인원 확인 실패', error))
    }

    private announceJoined() {
      void Promise.resolve(this.presence.publish(SURVIVAL_JOINED_CHANNEL, true)).catch((error) =>
        console.error('서바이벌 참가 인원 알림 실패', error),
      )
    }

    private async offerSurvival(client: Client) {
      const session = this.sessions.get(client.sessionId)
      if (!session) return
      const now = Date.now()
      const { startedAt, nextStartsAt } = deps.schedule(now)
      try {
        if (
          now < startedAt + deps.rules.joinWindowMs &&
          (await deps.record.isInvited(startedAt, session.userId)) &&
          !(await deps.record.hasLeft(startedAt, session.userId))
        ) {
          client.send(MSG_SURVIVAL_GO, { match: startedAt })
        }
        const accepted = await deps.record.isInvited(nextStartsAt, session.userId)
        client.send(MSG_SURVIVAL_INVITE, { match: nextStartsAt, accepted })
      } catch (error) {
        console.error('서바이벌 초대 확인 실패', session.userId, error)
      }
    }

    private async acceptSurvival(client: Client) {
      const session = this.sessions.get(client.sessionId)
      if (!session) return
      const match = deps.schedule(Date.now()).nextStartsAt
      try {
        const invited = await deps.record.invite(match, session.userId, deps.rules.maxPlayers)
        if (!invited) {
          client.send(MSG_SURVIVAL_REJECTED, { reason: 'full' })
          return
        }
        client.send(MSG_SURVIVAL_ACCEPTED, { match })
        this.announceJoined()
      } catch (error) {
        console.error('서바이벌 수락 저장 실패', session.userId, error)
        client.send(MSG_SURVIVAL_REJECTED, { reason: 'unavailable' })
      }
    }

    private async declineSurvival(client: Client) {
      const session = this.sessions.get(client.sessionId)
      if (!session) return
      const match = deps.schedule(Date.now()).nextStartsAt
      try {
        await deps.record.withdraw(match, session.userId)
        client.send(MSG_SURVIVAL_INVITE, { match, accepted: false })
        this.announceJoined()
      } catch (error) {
        console.error('서바이벌 불참 저장 실패', session.userId, error)
        client.send(MSG_SURVIVAL_REJECTED, { reason: 'unavailable' })
      }
    }

    private async renewChannel() {
      try {
        if (!(await deps.channelLock.renew(this.channel, this.roomId))) {
          console.error(`채널 ${this.channel}을 다른 방이 쓰고 있습니다`)
        }
      } catch (error) {
        console.error('채널 갱신 실패', error)
      }
    }

    private renewLocks() {
      for (const session of this.sessions.values()) {
        void this.userLock.renew(session.userId).catch(() => undefined)
      }
    }

    private handleMove(client: Client, message: unknown) {
      const session = this.sessions.get(client.sessionId)
      const player = this.state.players.get(client.sessionId)
      const parsed = parseMove(message)
      if (!session || !player || !parsed) return

      const correction = movePlayer(session, player, parsed, Date.now())
      if (correction) client.send(MSG_CORRECTION, correction)
    }

    private handleChat(client: Client, message: unknown) {
      const session = this.sessions.get(client.sessionId)
      const player = this.state.players.get(client.sessionId)
      if (!session || !player) return

      const parsed = parseChat(message)
      if (!parsed.ok) {
        client.send(MSG_CHAT_REJECTED, { reason: parsed.reason })
        return
      }
      const now = Date.now()
      if (!allowChat(session.chatTimestamps, now)) {
        client.send(MSG_CHAT_REJECTED, { reason: 'rate-limited' })
        return
      }
      const entry: ChatEntry = {
        id: randomUUID(),
        sessionId: client.sessionId,
        nickname: player.nickname,
        text: parsed.text,
        at: now,
      }
      // 마스킹 호출은 지금 바로 시작해 방 전체 채팅이 서로를 기다리지 않게 하고, 전달 순서만 큐로 지킨다.
      const masked = (deps.chatFilter ?? passThroughFilter).mask(entry.text)
      this.chatQueue = this.chatQueue
        .then(async () => this.publishChat({ ...entry, text: await masked }))
        .catch((error) => console.error('채팅 전달 실패', error))
    }

    private async publishChat(entry: ChatEntry) {
      try {
        await withTimeout(deps.chatHistory.append(this.channel, entry), CHAT_SAVE_TIMEOUT_MS)
      } catch (error) {
        console.error('채팅 저장 실패', error)
        this.clients.getById(entry.sessionId)?.send(MSG_CHAT_REJECTED, { reason: 'unavailable' })
        return
      }
      this.broadcast(MSG_CHAT, entry)
    }

    private async sendChatHistory(client: Client) {
      let messages: ChatEntry[] = []
      try {
        messages = await withTimeout(deps.chatHistory.recent(this.channel), CHAT_SAVE_TIMEOUT_MS)
      } catch (error) {
        console.error('채팅 내역 조회 실패', error)
      }
      client.send(MSG_CHAT_HISTORY, { messages })
    }

    private requestPresenceRefresh(sessionId: string) {
      const session = this.sessions.get(sessionId)
      if (!session || session.refreshScheduled) return
      if (session.refreshing) {
        session.refreshQueued = true
        return
      }
      const wait = PRESENCE_REFRESH_MIN_INTERVAL_MS - (Date.now() - session.lastRefreshAt)
      if (wait > 0) {
        session.refreshScheduled = true
        this.clock.setTimeout(() => {
          session.refreshScheduled = false
          void this.refreshPresence(sessionId)
        }, wait)
        return
      }
      void this.refreshPresence(sessionId)
    }

    private async refreshPresence(sessionId: string) {
      const session = this.sessions.get(sessionId)
      if (!session || session.refreshing) return
      session.lastRefreshAt = Date.now()
      session.refreshing = true
      try {
        const presence = await deps.api.fetchPresence(session.userId)
        const player = this.state.players.get(sessionId)
        if (!player) return
        if (presence.nickname) player.nickname = presence.nickname
        if (presence.avatar_colors) player.colors = colorsOf(presence.avatar_colors)
        player.expression = toExpression(presence.expression)
        wear(player, presence.equipment)
        player.studying = presence.studying
        player.studyStartedAt = presence.study_started_at ?? 0
      } catch {
        return
      } finally {
        session.refreshing = false
        if (session.refreshQueued) {
          session.refreshQueued = false
          this.requestPresenceRefresh(sessionId)
        }
      }
    }
  }
}
