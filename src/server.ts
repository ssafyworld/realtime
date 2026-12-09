import { createHash, timingSafeEqual } from 'node:crypto'

import { createEndpoint, createRouter, Server, type MatchMakerDriver, type Presence } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'

import type { ApiClient } from './api/apiClient.ts'
import type { ChatFilter } from './chat/chatFilter.ts'
import type { ChatHistory } from './chat/chatHistory.ts'
import type { ChannelLock } from './rooms/channelLock.ts'
import { ROOM_NAME, SURVIVAL_ROOM_NAME } from './constants.ts'
import { phaseAt, type PhaseWindow } from './gameTime/gameTime.ts'
import { isAllowedOrigin } from './origin.ts'
import { createSurvivalRoom } from './rooms/SurvivalRoom.ts'
import { createWorldRoom } from './rooms/WorldRoom.ts'
import { testArena, type Arena } from './survival/collision.ts'
import type { MatchRecord } from './survival/matchRecord.ts'
import { DEFAULT_RULES, type SurvivalRules } from './survival/rules.ts'
import { slotAt, type MatchSlot } from './survival/schedule.ts'

export type ServerDeps = {
  api: ApiClient
  chatHistory: ChatHistory
  chatFilter?: ChatFilter
  channelLock: ChannelLock
  allowedOrigins: readonly string[]
  spawn: { x: number; y: number }
  record: MatchRecord
  serviceToken: string
  rules?: Partial<SurvivalRules>
  phase?: (now: number) => PhaseWindow
  schedule?: (now: number) => MatchSlot
  arena?: Arena
  presence?: Presence
  driver?: MatchMakerDriver
  gracefullyShutdown?: boolean
}

function sameToken(given: string, expected: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(digest(given), digest(expected))
}

function internalRouter(deps: ServerDeps) {
  return createRouter({
    survivalStatus: createEndpoint('/internal/survival/users/:userId', { method: 'GET' }, async (context) => {
      const authorization = context.request?.headers.get('authorization') ?? ''
      if (!sameToken(authorization, `Bearer ${deps.serviceToken}`)) throw context.error('UNAUTHORIZED')
      const userId = Number(context.params.userId)
      if (!Number.isInteger(userId)) throw context.error('NOT_FOUND')
      return { in_survival: await deps.record.isInSurvival(userId) }
    }),
  })
}

export function createServer(deps: ServerDeps): Server {
  const rules = { ...DEFAULT_RULES, ...deps.rules }
  const phase = deps.phase ?? ((now: number) => phaseAt(now))
  const schedule = deps.schedule ?? ((now: number) => slotAt(now))
  const transport = new WebSocketTransport({
    beforeUpgrade: (request) => {
      if (!isAllowedOrigin(request.headers.get('origin'), deps.allowedOrigins)) {
        return new Response('origin not allowed', { status: 403 })
      }
    },
  })

  const server = new Server({
    transport,
    presence: deps.presence,
    driver: deps.driver,
    gracefullyShutdown: deps.gracefullyShutdown,
  })

  server.define(
    ROOM_NAME,
    createWorldRoom({
      api: deps.api,
      chatHistory: deps.chatHistory,
      chatFilter: deps.chatFilter,
      channelLock: deps.channelLock,
      spawn: deps.spawn,
      allowedOrigins: deps.allowedOrigins,
      record: deps.record,
      rules,
      phase,
      schedule,
    }),
  )
  server
    .define(
      SURVIVAL_ROOM_NAME,
      createSurvivalRoom({
        api: deps.api,
        record: deps.record,
        arena: deps.arena ?? testArena,
        rules,
        phase,
        schedule,
        allowedOrigins: deps.allowedOrigins,
      }),
    )
    .filterBy(['match'])
  server.router = internalRouter(deps)
  return server
}
