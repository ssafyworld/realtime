// 종단 간 확인: 실제 모델 서버(도커) + 실제 Redis(도커) + 실제 필터 코드 + 실제 realtime 서버 + WebSocket 클라이언트.
// 인증(api/)만 가짜. 실행: node node_modules/vite-node/dist/cli.mjs bench/e2eFilter.ts
import { ColyseusSDK } from '@colyseus/sdk'
import { boot } from '@colyseus/testing'
import { Redis } from 'ioredis'

import { ApiError, type ApiClient } from '../src/api/apiClient.ts'
import { createBadwordFilter } from '../src/chat/chatFilter.ts'
import { createRedisChatHistory } from '../src/chat/chatHistory.ts'
import { CHANNEL_LOCK_TTL_SECONDS, ROOM_NAME } from '../src/constants.ts'
import { createRedisChannelLock } from '../src/rooms/channelLock.ts'
import { createServer } from '../src/server.ts'

const ORIGIN = 'http://localhost:5173'
const ENDPOINT = 'ws://localhost:2568'
const redis = new Redis('redis://localhost:6379')
const api: ApiClient = {
  fetchMe: async (cookie) => {
    const m = /uid=(\d+)/.exec(cookie)
    if (!m) throw new ApiError(403, 'x')
    return { id: Number(m[1]) }
  },
  fetchPresence: async (id) => ({ id, nickname: `u${id}`, avatar_colors: null, expression: 'default', studying: false, study_started_at: null }),
}

const srv = await boot(
  createServer({
    api,
    chatHistory: createRedisChatHistory(redis),
    chatFilter: createBadwordFilter('http://127.0.0.1:8001', 0.95),
    channelLock: createRedisChannelLock(redis, CHANNEL_LOCK_TTL_SECONDS),
    allowedOrigins: [ORIGIN],
    spawn: { x: 840, y: 840 },
    gracefullyShutdown: false,
  }),
)
const mk = (uid: number) => new ColyseusSDK(ENDPOINT, { headers: { origin: ORIGIN, cookie: `uid=${uid}` } }).joinOrCreate(ROOM_NAME)
const watcher = await mk(1)
const [a, b] = await Promise.all([mk(2), mk(3)])

const delivered = new Map<string, number>()
const rejected = new Map<string, string>()
const sentAt = new Map<string, number>()
let lastSent = ''
watcher.onMessage('chat-history', () => undefined)
watcher.onMessage('chat', (m: { text: string }) => delivered.set(m.text, performance.now() - (sentAt.get(m.text) ?? 0)))
for (const c of [a, b]) c.onMessage('chat-rejected', (m: { reason: string }) => rejected.set(lastSent, m.reason))
a.onMessage('chat-history', () => undefined)
b.onMessage('chat-history', () => undefined)

const tag = Date.now().toString(36)
const cases: Array<[string, string]> = [
  ['정상', `안녕하세요 같이 게임해요 ${tag}`],
  ['욕설', `시발 존나 못하네 새끼야 ${tag}`],
  ['오탐방지(시발점)', `시발점에서 만나요 ${tag}`],
  ['정상', `ㅋㅋㅋ 수고했어요 ${tag}`],
  ['욕설', `ㅅㅂ 진짜 존나 짜증나네 ${tag}`],
  ['경계(시발역)', `지하철 시발역이라 앉아서 감 ${tag}`],
]
await new Promise((r) => setTimeout(r, 300))
for (const [i, [, text]] of cases.entries()) {
  lastSent = text
  sentAt.set(text, performance.now())
  ;(i % 2 === 0 ? a : b).send('chat', { text })
  await new Promise((r) => setTimeout(r, 600))
}

const stored = (await redis.lrange('world:chat-history:1', 0, -1)).filter((x) => x.includes(tag))
console.log('종류                  결과          지연   내용')
for (const [kind, text] of cases) {
  const result = delivered.has(text) ? '전달됨' : rejected.has(text) ? `차단(${rejected.get(text)})` : '무응답'
  const ms = delivered.get(text)
  console.log(`${kind.padEnd(18)}  ${result.padEnd(14)} ${ms !== undefined ? ms.toFixed(0).padStart(4) + 'ms' : '   - '}  ${text.replace(' ' + tag, '')}`)
}
console.log(`Redis에 저장된 이번 실행 메시지: ${stored.length}개`)
for (const s of stored) console.log('  저장:', JSON.parse(s).text.replace(' ' + tag, ''))
await Promise.all([watcher, a, b].map((r) => r.leave().catch(() => undefined)))
await srv.shutdown()
redis.disconnect()
process.exit(0)
