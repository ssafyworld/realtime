import { Server, type MatchMakerDriver, type Presence } from '@colyseus/core'
import { WebSocketTransport } from '@colyseus/ws-transport'

import type { ApiClient } from './api/apiClient.ts'
import { ROOM_NAME } from './constants.ts'
import { isAllowedOrigin } from './origin.ts'
import { createWorldRoom } from './rooms/WorldRoom.ts'

export type ServerDeps = {
  api: ApiClient
  allowedOrigins: readonly string[]
  spawn: { x: number; y: number }
  presence?: Presence
  driver?: MatchMakerDriver
  gracefullyShutdown?: boolean
}

export function createServer(deps: ServerDeps): Server {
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

  server.define(ROOM_NAME, createWorldRoom({ api: deps.api, spawn: deps.spawn, allowedOrigins: deps.allowedOrigins }))
  return server
}
