// 실제 모델 서버(REAL_URL, 기본 http://127.0.0.1:8000)를 대상으로 한 채팅 종단 지연 측정.
// 실행: node node_modules/vite-node/dist/cli.mjs bench/chatLatencyReal.ts
import { ColyseusSDK } from '@colyseus/sdk'
import { boot } from '@colyseus/testing'

import { ApiError, type ApiClient } from '../src/api/apiClient.ts'
import { createBadwordFilter, passThroughFilter, type ChatFilter } from '../src/chat/chatFilter.ts'
import { ROOM_NAME } from '../src/constants.ts'
import { createServer } from '../src/server.ts'

const URL_ = process.env.REAL_URL ?? 'http://127.0.0.1:8000'
const ORIGIN = 'http://localhost:5173'
const ENDPOINT = 'ws://localhost:2568'
const SENDERS = 30
const WORDS = ['안녕', '같이', '게임', '하실', '분', '지금', '어디야', '빨리', '와', '수고했어', '한판', '더', 'ㅋㅋㅋ', '아이템', '팔아요', '던전', '가자', '힐', '좀', '줘', '진짜', '잘한다', '뭐하냐', '시발점', '렉', '걸려']
const sentence = () => Array.from({ length: 2 + Math.floor(Math.random() * 10) }, () => WORDS[Math.floor(Math.random() * WORDS.length)]).join(' ')

const api: ApiClient = {
  fetchMe: async (cookie) => {
    const m = /uid=(\d+)/.exec(cookie)
    if (!m) throw new ApiError(403, 'x')
    return { id: Number(m[1]) }
  },
  fetchPresence: async (id) => ({ id, nickname: `u${id}`, avatar_colors: null, expression: 'default', studying: false, study_started_at: null }),
}
const history = { append: async () => undefined, recent: async () => [] }
const lock = { claim: async () => 1, renew: async () => true, release: async () => undefined }
const pct = (a: number[], p: number) => a[Math.min(a.length - 1, Math.floor((a.length * p) / 100))]!.toFixed(1)

async function scenario(label: string, filter: ChatFilter, mode: 'spread' | 'burst') {
  const srv = await boot(createServer({ api, chatHistory: history, chatFilter: filter, channelLock: lock, allowedOrigins: [ORIGIN], spawn: { x: 840, y: 840 }, gracefullyShutdown: false }))
  const mk = (uid: number) => new ColyseusSDK(ENDPOINT, { headers: { origin: ORIGIN, cookie: `uid=${uid}` } }).joinOrCreate(ROOM_NAME)
  const watcher = await mk(1)
  const senders = await Promise.all(Array.from({ length: SENDERS }, (_, i) => mk(i + 2)))
  const sentAt = new Map<string, number>()
  const lat: number[] = []
  watcher.onMessage('chat-history', () => undefined)
  watcher.onMessage('chat', (m: { text: string }) => {
    const t = sentAt.get(m.text)
    if (t !== undefined) lat.push(performance.now() - t)
  })
  await new Promise((r) => setTimeout(r, 300))
  const rounds = 4
  for (let round = 0; round < rounds; round++) {
    senders.forEach((s, i) => {
      const send = () => {
        const text = `${sentence()} ${round}-${i}`
        sentAt.set(text, performance.now())
        s.send('chat', { text })
      }
      mode === 'burst' ? send() : setTimeout(send, i * 20)
    })
    await new Promise((r) => setTimeout(r, mode === 'burst' ? 2500 : 1500))
  }
  lat.sort((a, b) => a - b)
  console.log(`${label.padEnd(30)} n=${String(lat.length).padStart(3)}/${SENDERS * rounds}  p50=${pct(lat, 50).padStart(6)}  p95=${pct(lat, 95).padStart(6)}  max=${lat.at(-1)!.toFixed(1).padStart(6)} ms`)
  await Promise.all([watcher, ...senders].map((r) => r.leave().catch(() => undefined)))
  await srv.shutdown()
}

const real = createBadwordFilter(URL_, 0.95)
console.log('--- 분산 전송 (30명, 20ms 간격)')
await scenario('필터 없음(기준)', passThroughFilter, 'spread')
await scenario('실제 모델 (워밍업 후)', real, 'spread')
console.log('--- 동시 폭주 (30명 동시)')
await scenario('필터 없음(기준)', passThroughFilter, 'burst')
await scenario('실제 모델', real, 'burst')
process.exit(0)
