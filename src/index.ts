import { RedisDriver } from '@colyseus/redis-driver'
import { RedisPresence } from '@colyseus/redis-presence'
import { Redis } from 'ioredis'

import { createApiClient } from './api/apiClient.ts'
import { createBadwordFilter, passThroughFilter } from './chat/chatFilter.ts'
import { createRedisChatHistory } from './chat/chatHistory.ts'
import { loadConfig } from './config.ts'
import { CHANNEL_LOCK_TTL_SECONDS } from './constants.ts'
import { createRedisChannelLock } from './rooms/channelLock.ts'
import { createServer } from './server.ts'

const config = loadConfig()
const redis = new Redis(config.redisUrl)
redis.on('error', (error) => console.error('redis 연결 오류', error.message))

const server = createServer({
  api: createApiClient(config.apiBaseUrl, config.serviceToken),
  chatHistory: createRedisChatHistory(redis),
  chatFilter: config.badwordApiUrl
    ? createBadwordFilter(config.badwordApiUrl, config.badwordBlockThreshold)
    : passThroughFilter,
  channelLock: createRedisChannelLock(redis, CHANNEL_LOCK_TTL_SECONDS),
  allowedOrigins: config.allowedOrigins,
  spawn: { x: config.spawnX, y: config.spawnY },
  presence: new RedisPresence(config.redisUrl),
  driver: new RedisDriver(config.redisUrl),
})

server.onShutdown(() => {
  redis.disconnect()
})

await server.listen(config.port)
console.log(`realtime listening on :${config.port}`)
