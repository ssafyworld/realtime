// 채팅 종단 지연 측정: 보낸 시각 → 다른 클라이언트가 chat을 받은 시각.
// 모델 서버는 지정 지연을 흉내 내는 스텁(HTTP는 실제 fetch 경로). 실행: npx vite-node bench/chatLatency.ts
import { createServer as createHttp } from 'node:http'
import type { AddressInfo } from 'node:net'

import { ColyseusSDK } from '@colyseus/sdk'
import { boot } from '@colyseus/testing'

import { ApiError, type ApiClient } from '../src/api/apiClient.ts'
import { createBadwordFilter, passThroughFilter, type ChatFilter } from '../src/chat/chatFilter.ts'
import { ROOM_NAME } from '../src/constants.ts'
import { createServer } from '../src/server.ts'

const ORIGIN = 'http://localhost:5173'
const ENDPOINT = 'ws://localhost:2568'
const SENDERS = 30
const api: ApiClient = {
  fetchMe: async (cookie) => {
    const m = /uid=(\d+)/.exec(cookie)
    if (!m) throw new ApiError(403, 'x')
    return { id: Number(m[1]) }
  },
  fetchPresence: async (id) => ({ id, nickname: `u${id}`, avatar_colors: null, expression: 'default', studying: false, study_started_at: null }),
}
const store: unknown[] = []
const history = { append: async (_c: number, e: unknown) => void store.push(e), recent: async () => [] }
const lock = { claim: async () => 1, renew: async () => true, release: async () => undefined }

let delayMs = 0
const stub = createHttp((req, res) => {
  let body = ''
  req.on('data', (chunk) => (body += chunk))
  req.on('end', () => setTimeout(() => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ masked: JSON.parse(body).text })), delayMs))
})
await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r))
const stubUrl = `http://127.0.0.1:${(stub.address() as AddressInfo).port}`

// 룸 큐 안에서 모델 호출을 순차로 기다리는 설계를 흉내 내는 비교용 래퍼
function serialized(inner: ChatFilter): ChatFilter {
  let tail: Promise<unknown> = Promise.resolve()
  return { mask: (t) => (tail = tail.then(() => inner.mask(t))) as Promise<string> }
}

const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor((a.length * p) / 100))]!.toFixed(1)

async function scenario(label: string, filter: ChatFilter, delay: number, mode: 'spread' | 'burst') {
  delayMs = delay
  const srv = await boot(createServer({ api, chatHistory: history, chatFilter: filter, channelLock: lock, allowedOrigins: [ORIGIN], spawn: { x: 840, y: 840 }, gracefullyShutdown: false }))
  const mk = (uid: number) => new ColyseusSDK(ENDPOINT, { headers: { origin: ORIGIN, cookie: `uid=${uid}` } }).joinOrCreate(ROOM_NAME)
  const watcher = await mk(1)
  const senders = await Promise.all(Array.from({ length: SENDERS }, (_, i) => mk(i + 2)))
  const sentAt = new Map<string, number>()
  const lat: number[] = []
  let got = 0
  watcher.onMessage('chat-history', () => undefined)
  watcher.onMessage('chat', (m: { text: string }) => {
    const t = sentAt.get(m.text)
    if (t !== undefined) {
      lat.push(performance.now() - t)
      got++
    }
  })
  await new Promise((r) => setTimeout(r, 300))
  const rounds = 4
  for (let round = 0; round < rounds; round++) {
    senders.forEach((s, i) => {
      const send = () => {
        const text = `r${round}-${i}`
        sentAt.set(text, performance.now())
        s.send('chat', { text })
      }
      mode === 'burst' ? send() : setTimeout(send, i * 20)
    })
    await new Promise((r) => setTimeout(r, mode === 'burst' ? 4000 : 1500))
  }
  lat.sort((a, b) => a - b)
  console.log(`${label.padEnd(34)} n=${String(lat.length).padStart(3)}/${SENDERS * rounds}  p50=${pct(lat, 50).padStart(7)}  p95=${pct(lat, 95).padStart(7)}  max=${lat.at(-1)!.toFixed(1).padStart(7)} ms`)
  await Promise.all([watcher, ...senders].map((r) => r.leave().catch(() => undefined)))
  await srv.shutdown()
}

console.log('--- 분산 전송 (30명이 20ms 간격으로 순차 전송, 4라운드)')
await scenario('필터 없음(기준)', passThroughFilter, 0, 'spread')
for (const d of [6, 35, 100]) await scenario(`모델 응답 ${d}ms`, createBadwordFilter(stubUrl, 0.95), d, 'spread')
await scenario('모델 무응답(200ms 타임아웃)', createBadwordFilter(stubUrl, 0.95), 10_000, 'spread')
console.log('--- 동시 폭주 (30명이 같은 순간 전송, 4라운드)')
await scenario('필터 없음(기준)', passThroughFilter, 0, 'burst')
await scenario('모델 35ms · 병렬 호출(현재 구현)', createBadwordFilter(stubUrl, 0.95), 35, 'burst')
await scenario('모델 35ms · 큐 안 순차 호출(비교)', serialized(createBadwordFilter(stubUrl, 0.95)), 35, 'burst')
await scenario('모델 무응답 · 병렬(현재 구현)', createBadwordFilter(stubUrl, 0.95), 10_000, 'burst')
await scenario('모델 무응답 · 큐 안 순차(비교)', serialized(createBadwordFilter(stubUrl, 0.95)), 10_000, 'burst')
stub.closeAllConnections()
stub.close()
process.exit(0)

