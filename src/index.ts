import { RedisDriver } from '@colyseus/redis-driver'
import { RedisPresence } from '@colyseus/redis-presence'

import { createApiClient } from './api/apiClient.ts'
import { loadConfig } from './config.ts'
import { createServer } from './server.ts'

const config = loadConfig()

const server = createServer({
  api: createApiClient(config.apiBaseUrl, config.serviceToken),
  allowedOrigins: config.allowedOrigins,
  spawn: { x: config.spawnX, y: config.spawnY },
  presence: new RedisPresence(config.redisUrl),
  driver: new RedisDriver(config.redisUrl),
})

await server.listen(config.port)
console.log(`realtime listening on :${config.port}`)
