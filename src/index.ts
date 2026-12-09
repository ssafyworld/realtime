import { RedisDriver } from '@colyseus/redis-driver'
import { RedisPresence } from '@colyseus/redis-presence'
import { Redis } from 'ioredis'

import { createApiClient } from './api/apiClient.ts'
import { createBadwordFilter, passThroughFilter } from './chat/chatFilter.ts'
import { createRedisChatHistory } from './chat/chatHistory.ts'
import { loadConfig } from './config.ts'
import { CHANNEL_LOCK_TTL_SECONDS } from './constants.ts'
import { createRedisChannelLock } from './rooms/channelLock.ts'
import { createRedisMatchRecord } from './survival/matchRecord.ts'
import { slotAt } from './survival/schedule.ts'
import { createServer } from './server.ts'

const config = loadConfig()
const redis = new Redis(config.redisUrl)
redis.on('error', (error) => console.error('redis 연결 오류', error.message))

const chatFilter = config.badwordApiUrl
  ? createBadwordFilter(config.badwordApiUrl, config.badwordThreshold)
  : passThroughFilter

const server = createServer({
  api: createApiClient(config.apiBaseUrl, config.serviceToken),
  chatHistory: createRedisChatHistory(redis),
  chatFilter,
  channelLock: createRedisChannelLock(redis, CHANNEL_LOCK_TTL_SECONDS),
  allowedOrigins: config.allowedOrigins,
  spawn: { x: config.spawnX, y: config.spawnY },
  record: createRedisMatchRecord(redis),
  serviceToken: config.serviceToken,
  rules: { minPlayers: config.survivalMinPlayers },
  schedule: (now) => slotAt(now, config.survivalTimeOffsetMs),
  presence: new RedisPresence(config.redisUrl),
  driver: new RedisDriver(config.redisUrl),
})

server.onShutdown(() => {
  redis.disconnect()
})

await server.listen(config.port)
console.log(`realtime listening on :${config.port}`)

// 서버 시작을 막지 않고 백그라운드로 모델 서버를 데운다.
void chatFilter.warmup?.().then((ok) => ok && console.log('욕설 점수 API 워밍업 완료'))
