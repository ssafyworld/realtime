import { matchMaker } from '@colyseus/core'
import { ColyseusSDK } from '@colyseus/sdk'
import { boot, type ColyseusTestServer } from '@colyseus/testing'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'

import { ApiError, type ApiClient, type Presence } from '../src/api/apiClient.ts'
import type { ChatFilter } from '../src/chat/chatFilter.ts'
import type { ChatEntry, ChatHistory } from '../src/chat/chatHistory.ts'
import type { ChannelLock } from '../src/rooms/channelLock.ts'
import { CHAT_LIMIT_COUNT, MOVE_BUDGET_CAP, MSG_SERVER_TIME, MSG_STUDY_SYNC, ROOM_NAME } from '../src/constants.ts'
import { phaseAt } from '../src/gameTime/gameTime.ts'
import { createServer } from '../src/server.ts'
import { fakeMatchRecord } from './fakeMatchRecord.ts'

const ORIGIN = 'http://localhost:5173'
const ENDPOINT = 'ws://localhost:2568'
const SPAWN = { x: 840, y: 840 }

const presences = new Map<number, Presence>()
let presenceFailure = false
let presenceStatus = 0
const stopCalls: number[] = []
let stopBehavior: (userId: number) => Promise<void> = async () => undefined

const fakeApi: ApiClient = {
  async fetchMe(cookie) {
    const match = /uid=(\d+)/.exec(cookie)
    if (!match) throw new ApiError(403, 'forbidden')
    return { id: Number(match[1]) }
  },
  async fetchPresence(userId) {
    if (presenceFailure) throw new ApiError(presenceStatus, 'down')
    const presence = presences.get(userId)
    if (!presence) throw new ApiError(404, 'not found')
    return presence
  },
  async stopStudy(userId) {
    stopCalls.push(userId)
    await stopBehavior(userId)
    return { stopped: true }
  },
  async steal() {
    const balance = { balance_ms: 0, debt_ms: 0, steal_seq: 0 }
    return { amount_ms: 0, thief: balance, victim: balance }
  },
  async forfeit() {
    return { balance_ms: 0, debt_ms: 0 }
  },
}

const saved: ChatEntry[] = []
let appendBehavior: (entry: ChatEntry) => Promise<void> = async () => undefined
let recentFailure = false

let filterBehavior: (text: string) => Promise<string> = async (text) => text
const fakeFilter: ChatFilter = { mask: (text) => filterBehavior(text) }

const channelOf = new Map<string, number>()
const channels = new Map<number, string>()

const fakeHistory: ChatHistory = {
  async append(channel, entry) {
    await appendBehavior(entry)
    channelOf.set(entry.id, channel)
    saved.push(entry)
  },
  async recent(channel) {
    if (recentFailure) throw new Error('down')
    return saved.filter((entry) => (channelOf.get(entry.id) ?? 1) === channel)
  },
}

const fakeChannelLock: ChannelLock = {
  async claim(owner) {
    let channel = 1
    while (channels.has(channel)) channel++
    channels.set(channel, owner)
    return channel
  },
  async renew() {
    return true
  },
  async release(channel, owner) {
    if (channels.get(channel) === owner) channels.delete(channel)
  },
}

function seed(id: number, overrides: Partial<Presence> = {}) {
  presences.set(id, {
    id,
    nickname: `user${id}`,
    avatar_colors: ['#111111', '#222222', '#333333', '#444444'],
    expression: 'default',
    equipment: { hat: null, glasses: null, top: null, weapon: 'club' },
    studying: false,
    study_started_at: null,
    ...overrides,
  })
}

function sdkFor(headers: Record<string, string>) {
  return new ColyseusSDK(ENDPOINT, { headers })
}

function login(uid: number) {
  return sdkFor({ origin: ORIGIN, cookie: `sessionid=abc; uid=${uid}` })
}

async function waitFor(condition: () => boolean, timeoutMs = 3000) {
  const start = Date.now()
  for (;;) {
    try {
      if (condition()) return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

async function rejection(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    return (error as Error).message
  }
  throw new Error('연결이 거부되어야 합니다')
}

let server: ColyseusTestServer
const open: Array<{ leave: (consented?: boolean) => Promise<number> }> = []

function track<T extends { leave: (consented?: boolean) => Promise<number> }>(room: T): T {
  open.push(room)
  return room
}

beforeAll(async () => {
  server = await boot(
    createServer({
      api: fakeApi,
      chatHistory: fakeHistory,
      chatFilter: fakeFilter,
      channelLock: fakeChannelLock,
      allowedOrigins: [ORIGIN],
      spawn: SPAWN,
      record: fakeMatchRecord(),
      serviceToken: 'test-token',
      gracefullyShutdown: false,
    }),
  )
})

afterAll(async () => {
  await server.shutdown()
})

afterEach(async () => {
  filterBehavior = async (text) => text
  presenceFailure = false
  presenceStatus = 0
  for (const room of open.splice(0)) {
    await room.leave().catch(() => undefined)
  }
  for (;;) {
    const listings = await matchMaker.query({ name: ROOM_NAME })
    if (listings.length === 0 && channels.size === 0) break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  presences.clear()
  saved.length = 0
  channelOf.clear()
  appendBehavior = async () => undefined
  recentFailure = false
  stopCalls.length = 0
  stopBehavior = async () => undefined
})

function worldOf(room: { state: any }) {
  return room.state.players as Map<string, any>
}

function dropConnection(room: { connection: { close: (code?: number) => void; isOpen: boolean } }) {
  room.connection.close(3000)
}

describe('게임 시간', () => {
  it('입장하면 현재 단계가 상태에 실린다', async () => {
    seed(1)
    const before = phaseAt(Date.now())
    const room = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => Boolean(room.state.timePhase))
    const after = phaseAt(Date.now())
    const candidates = [before, after]
    expect(candidates.map((c) => c.phase)).toContain(room.state.timePhase)
    const matched = candidates.find((c) => c.phase === room.state.timePhase)!
    expect(room.state.timePhaseStartedAt).toBe(matched.startedAt)
    expect(room.state.timePhaseEndsAt).toBe(matched.endsAt)
  })

  it('입장하면 서버 현재 시각을 받는다', async () => {
    seed(1)
    const room = await login(1).joinOrCreate(ROOM_NAME)
    track(room)
    let received: { now: number } | undefined
    room.onMessage(MSG_SERVER_TIME, (message: { now: number }) => {
      received = message
    })
    const requestedAt = Date.now()
    await waitFor(() => received !== undefined)
    expect(Math.abs(received!.now - requestedAt)).toBeLessThan(3000)
  })

  it('서로 다른 방도 같은 단계와 경계를 본다', async () => {
    seed(1)
    seed(2)
    const roomA = await matchMaker.createRoom(ROOM_NAME, {})
    const roomB = await matchMaker.createRoom(ROOM_NAME, {})
    expect(roomA.roomId).not.toBe(roomB.roomId)
    const first = track(await login(1).joinById(roomA.roomId))
    const second = track(await login(2).joinById(roomB.roomId))
    await waitFor(() => Boolean(first.state.timePhase) && Boolean(second.state.timePhase))
    expect(second.state.timePhase).toBe(first.state.timePhase)
    expect(second.state.timePhaseStartedAt).toBe(first.state.timePhaseStartedAt)
    expect(second.state.timePhaseEndsAt).toBe(first.state.timePhaseEndsAt)
  })
})

describe('접속과 인증', () => {
  it('인증된 사용자는 스폰 위치에 나타난다', async () => {
    seed(1)
    const room = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(room).size === 1)
    const me = worldOf(room).get(room.sessionId)
    expect(me.nickname).toBe('user1')
    expect([me.x, me.y]).toEqual([SPAWN.x, SPAWN.y])
    expect(Array.from(me.colors)).toEqual(['#111111', '#222222', '#333333', '#444444'])
  })

  it('공부 중에 입장하면 시작 시각이 상태에 실린다', async () => {
    seed(1, { studying: true, study_started_at: 1_700_000_000_000 })
    const room = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(room).size === 1)
    const me = worldOf(room).get(room.sessionId)
    expect(me.studying).toBe(true)
    expect(me.studyStartedAt).toBe(1_700_000_000_000)
  })

  it('공부 중이 아니면 시작 시각은 0이다', async () => {
    seed(1)
    const room = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(room).size === 1)
    expect(worldOf(room).get(room.sessionId).studyStartedAt).toBe(0)
  })

  it('상태에 userId와 개인정보가 없다', async () => {
    seed(7)
    const room = track(await login(7).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(room).size === 1)
    const me = worldOf(room).get(room.sessionId)
    const serialized = JSON.stringify(me.toJSON())
    expect(Object.keys(me.toJSON()).sort()).toEqual(['colors', 'expression', 'facing', 'glasses', 'hat', 'moving', 'nickname', 'studyStartedAt', 'studying', 'top', 'vx', 'vy', 'x', 'y'])
    expect(serialized).not.toContain('userId')
  })

  it('Origin이 없거나 허용 목록 밖이면 거부한다', async () => {
    seed(1)
    await rejection(sdkFor({ cookie: 'uid=1' }).joinOrCreate(ROOM_NAME))
    await rejection(sdkFor({ origin: 'http://evil.example', cookie: 'uid=1' }).joinOrCreate(ROOM_NAME))
  })

  it('쿠키가 없으면 거부한다', async () => {
    expect(await rejection(sdkFor({ origin: ORIGIN }).joinOrCreate(ROOM_NAME))).toContain('unauthenticated')
  })

  it('api가 인증을 거부하면 접속하지 못한다', async () => {
    seed(1)
    expect(await rejection(sdkFor({ origin: ORIGIN, cookie: 'sessionid=expired' }).joinOrCreate(ROOM_NAME))).toContain(
      'unauthenticated',
    )
  })

  it('api가 죽어 있으면 접속하지 못한다', async () => {
    seed(1)
    presenceFailure = true
    expect(await rejection(login(1).joinOrCreate(ROOM_NAME))).toContain('api-unavailable')
  })

  it('서비스 토큰이 거부돼도 사용자에게는 api-unavailable로 알린다', async () => {
    seed(1)
    presenceFailure = true
    presenceStatus = 403
    expect(await rejection(login(1).joinOrCreate(ROOM_NAME))).toContain('api-unavailable')
  })

  it('닉네임이 없는 사용자는 거부한다', async () => {
    seed(1, { nickname: null })
    expect(await rejection(login(1).joinOrCreate(ROOM_NAME))).toContain('profile-required')
  })

  it('같은 계정의 두 번째 접속은 거부하고 첫 접속은 유지한다', async () => {
    seed(1)
    const first = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(first).size === 1)
    expect(await rejection(login(1).joinOrCreate(ROOM_NAME))).toContain('already-connected')
    expect(worldOf(first).size).toBe(1)
  })

  it('나가면 같은 계정이 다시 접속할 수 있다', async () => {
    seed(1)
    const first = await login(1).joinOrCreate(ROOM_NAME)
    await first.leave()
    const again = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(again).size === 1)
  })
})

describe('이동', () => {
  it('정상 이동은 서버 상태에 반영되고 다른 사람에게 보인다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    a.send('move', { x: SPAWN.x + 30, y: SPAWN.y, facing: 'right', moving: true })
    await waitFor(() => worldOf(b).get(a.sessionId)?.x === SPAWN.x + 30)
    expect(worldOf(b).get(a.sessionId).moving).toBe(true)
  })

  it('연속으로 움직이면 서버가 속도를 계산해 내려보낸다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    for (let i = 1; i <= 8; i++) {
      a.send('move', { x: SPAWN.x + i * 17, y: SPAWN.y, facing: 'right', moving: true })
      await new Promise((resolve) => setTimeout(resolve, 66))
    }
    await waitFor(() => (worldOf(b).get(a.sessionId)?.vx ?? 0) > 100)
    expect(worldOf(b).get(a.sessionId).vy).toBe(0)
    a.send('move', { x: SPAWN.x + 8 * 17, y: SPAWN.y, facing: 'right', moving: false })
    await waitFor(() => worldOf(b).get(a.sessionId)?.vx === 0)
  })

  it('순간이동은 거부하고 correction을 보낸다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    const corrections: unknown[] = []
    a.onMessage('correction', (message) => corrections.push(message))
    a.send('move', { x: SPAWN.x + MOVE_BUDGET_CAP + 500, y: SPAWN.y, facing: 'right', moving: true })
    await waitFor(() => corrections.length === 1)
    expect(corrections[0]).toEqual(SPAWN)
    expect(worldOf(a).get(a.sessionId).x).toBe(SPAWN.x)
  })

  it('형식이 틀린 이동 메시지는 무시한다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    a.send('move', { x: 'abc', y: null })
    a.send('move', { x: SPAWN.x + 10, y: SPAWN.y, facing: 'right', moving: true })
    await waitFor(() => worldOf(a).get(a.sessionId).x === SPAWN.x + 10)
  })
})

describe('채팅', () => {
  it('모두에게 전달되고 보낸 사람 닉네임이 붙는다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    const received: any[] = []
    b.onMessage('chat', (message) => received.push(message))
    a.send('chat', { text: '안녕하세요' })
    await waitFor(() => received.length === 1)
    expect(received[0]).toMatchObject({ sessionId: a.sessionId, nickname: 'user1', text: '안녕하세요' })
  })

  it('속도 제한을 넘으면 보낸 사람에게 chat-rejected를 준다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    const received: any[] = []
    const rejected: any[] = []
    b.onMessage('chat', (message) => received.push(message))
    a.onMessage('chat-rejected', (message) => rejected.push(message))
    for (let i = 0; i < CHAT_LIMIT_COUNT + 2; i++) a.send('chat', { text: `m${i}` })
    await waitFor(() => rejected.length === 2)
    expect(rejected[0]).toEqual({ reason: 'rate-limited' })
    expect(received).toHaveLength(CHAT_LIMIT_COUNT)
  })

  it('가려진 문장을 저장하고 보낸 사람을 포함한 모두에게 전달한다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    filterBehavior = async (text) => text.replace('bad', '***')
    const mine: any[] = []
    const others: any[] = []
    const rejected: any[] = []
    a.onMessage('chat', (message) => mine.push(message.text))
    b.onMessage('chat', (message) => others.push(message.text))
    a.onMessage('chat-rejected', (message) => rejected.push(message))
    const savedBefore = saved.length
    a.send('chat', { text: 'bad word' })
    await waitFor(() => mine.length === 1 && others.length === 1)
    expect(mine).toEqual(['*** word'])
    expect(others).toEqual(['*** word'])
    expect(saved.slice(savedBefore).map((e) => e.text)).toEqual(['*** word'])
    expect(rejected).toEqual([])
  })

  it('필터 응답이 뒤바뀌어 도착해도 전달 순서는 보낸 순서를 지킨다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    filterBehavior = async (text) => {
      await new Promise((resolve) => setTimeout(resolve, text === 'first' ? 150 : 0))
      return text
    }
    const received: any[] = []
    b.onMessage('chat', (message) => received.push(message.text))
    a.send('chat', { text: 'first' })
    a.send('chat', { text: 'second' })
    await waitFor(() => received.length === 2)
    expect(received).toEqual(['first', 'second'])
  })

  it('너무 긴 메시지는 전달하지 않는다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    const rejected: any[] = []
    a.onMessage('chat-rejected', (message) => rejected.push(message))
    a.send('chat', { text: 'a'.repeat(201) })
    await waitFor(() => rejected.length === 1)
    expect(rejected[0]).toEqual({ reason: 'too-long' })
  })
})

describe('채팅 내역', () => {
  const entry = (id: string): ChatEntry => ({ id, sessionId: 's', nickname: 'n', text: id, at: 1 })

  async function joinListening(uid: number) {
    const room = track(await login(uid).joinOrCreate(ROOM_NAME))
    const histories: ChatEntry[][] = []
    const received: ChatEntry[] = []
    const rejected: unknown[] = []
    room.onMessage('chat-history', (message: { messages: ChatEntry[] }) => histories.push(message.messages))
    room.onMessage('chat', (message: ChatEntry) => received.push(message))
    room.onMessage('chat-rejected', (message) => rejected.push(message))
    await waitFor(() => histories.length === 1)
    return { room, histories, received, rejected }
  }

  it('입장하면 저장된 내역을 받는다', async () => {
    seed(1)
    saved.push(entry('a'), entry('b'))
    const { histories } = await joinListening(1)
    expect(histories[0]!.map((m) => m.id)).toEqual(['a', 'b'])
  })

  it('내역 조회에 실패해도 입장하고 빈 내역을 받는다', async () => {
    seed(1)
    recentFailure = true
    const { histories } = await joinListening(1)
    expect(histories[0]).toEqual([])
  })

  it('저장이 끝난 뒤에 전달하고 id가 같다', async () => {
    seed(1)
    const { room, received } = await joinListening(1)
    let release = () => {}
    appendBehavior = () => new Promise<void>((resolve) => (release = resolve))
    room.send('chat', { text: 'hi' })
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(received).toHaveLength(0)
    release()
    await waitFor(() => received.length === 1)
    expect(received[0]!.id).toBe(saved[0]!.id)
  })

  it('앞 메시지 저장이 느려도 순서가 유지된다', async () => {
    seed(1)
    const { room, received } = await joinListening(1)
    appendBehavior = (m) => new Promise((resolve) => setTimeout(resolve, m.text === 'first' ? 200 : 0))
    room.send('chat', { text: 'first' })
    room.send('chat', { text: 'second' })
    await waitFor(() => received.length === 2)
    expect(received.map((m) => m.text)).toEqual(['first', 'second'])
    expect(saved.map((m) => m.text)).toEqual(['first', 'second'])
  })

  it('저장에 실패하면 보낸 사람에게만 unavailable을 주고 다음 메시지는 전달한다', async () => {
    seed(1)
    const { room, received, rejected } = await joinListening(1)
    appendBehavior = async (m) => {
      if (m.text === 'bad') throw new Error('down')
    }
    room.send('chat', { text: 'bad' })
    room.send('chat', { text: 'good' })
    await waitFor(() => received.length === 1)
    expect(rejected).toEqual([{ reason: 'unavailable' }])
    expect(received[0]!.text).toBe('good')
  })

  it('저장이 3초를 넘기면 unavailable을 준다', async () => {
    seed(1)
    const { room, received, rejected } = await joinListening(1)
    appendBehavior = () => new Promise<void>(() => {})
    room.send('chat', { text: 'hang' })
    await waitFor(() => rejected.length === 1, 5000)
    expect(received).toHaveLength(0)
  }, 10000)

  it('방마다 내역이 따로이고, 없어진 방의 채널 번호를 다시 쓴다', async () => {
    seed(1)
    seed(2)
    const first = await login(1).create(ROOM_NAME)
    const second = track(await login(2).create(ROOM_NAME))
    const received: ChatEntry[] = []
    first.onMessage('chat', (message: ChatEntry) => received.push(message))
    first.send('chat', { text: 'only first' })
    await waitFor(() => received.length === 1)
    expect(channelOf.get(received[0]!.id)).toBe(1)
    expect(await fakeHistory.recent(2)).toEqual([])
    expect([...channels.keys()].sort()).toEqual([1, 2])

    await first.leave()
    await waitFor(() => !channels.has(1))
    track(await login(1).create(ROOM_NAME))
    expect([...channels.keys()].sort()).toEqual([1, 2])
    expect(second.roomId).not.toBe(first.roomId)
  })

  it('저장 중에 다시 연결해도 unavailable을 받는다', async () => {
    seed(1)
    const sdk = login(1)
    const a = await sdk.joinOrCreate(ROOM_NAME)
    a.reconnection.enabled = false
    let fail = () => {}
    appendBehavior = () => new Promise<void>((_, reject) => (fail = () => reject(new Error('down'))))
    a.send('chat', { text: 'hi' })
    await new Promise((resolve) => setTimeout(resolve, 150))
    const token = a.reconnectionToken
    dropConnection(a)

    const back = track(await sdk.reconnect(token))
    const rejected: unknown[] = []
    back.onMessage('chat-rejected', (message) => rejected.push(message))
    fail()
    await waitFor(() => rejected.length === 1)
    expect(rejected).toEqual([{ reason: 'unavailable' }])
  })

  it('토큰으로 다시 연결해도(새로고침) 내역을 받는다', async () => {
    seed(1)
    const sdk = login(1)
    const a = await sdk.joinOrCreate(ROOM_NAME)
    a.reconnection.enabled = false
    const token = a.reconnectionToken
    dropConnection(a)
    saved.push(entry('missed'))

    const back = track(await sdk.reconnect(token))
    const histories: ChatEntry[][] = []
    back.onMessage('chat-history', (message: { messages: ChatEntry[] }) => histories.push(message.messages))
    await waitFor(() => histories.length >= 1)
    expect(histories[0]!.map((m) => m.id)).toEqual(['missed'])
  })
})

describe('표정', () => {
  it('저장된 표정이 없으면 기본 표정이다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    expect(worldOf(a).get(a.sessionId).expression).toBe('default')
  })

  it('저장된 표정으로 입장한다', async () => {
    seed(1, { expression: 'smile' })
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    expect(worldOf(a).get(a.sessionId).expression).toBe('smile')
  })

  it('저장된 값이 목록에 없으면 기본 표정으로 입장한다', async () => {
    seed(1, { expression: 'evil' })
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    expect(worldOf(a).get(a.sessionId).expression).toBe('default')
  })

  it('presence-refresh를 받으면 바뀐 표정이 다른 사람에게도 보인다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    seed(1, { expression: 'cry' })
    a.send('presence-refresh')
    await waitFor(() => worldOf(b).get(a.sessionId)?.expression === 'cry')
    expect(worldOf(b).get(b.sessionId).expression).toBe('default')
  })
})

describe('착용 아이템', () => {
  it('착용한 아이템으로 입장하고 빈 칸은 빈 문자열이다', async () => {
    seed(1, { equipment: { hat: 'crown', glasses: null, top: 'hoodie', weapon: 'club' } })
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    const me = worldOf(a).get(a.sessionId)
    expect([me.hat, me.glasses, me.top]).toEqual(['crown', '', 'hoodie'])
  })

  it('presence-refresh를 받으면 갈아입은 아이템이 다른 사람에게도 보인다', async () => {
    seed(1, { equipment: { hat: 'crown', glasses: null, top: null, weapon: 'club' } })
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    seed(1, { equipment: { hat: null, glasses: 'goggles', top: null, weapon: 'club' } })
    a.send('presence-refresh')
    await waitFor(() => worldOf(b).get(a.sessionId)?.glasses === 'goggles')
    expect(worldOf(b).get(a.sessionId).hat).toBe('')
  })
})

describe('표시 정보 갱신', () => {
  it('presence-refresh를 받으면 api에서 다시 읽어 반영한다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    seed(1, {
      studying: true,
      study_started_at: 1_700_000_000_000,
      nickname: '새이름',
      avatar_colors: ['#aaaaaa', '#bbbbbb', '#cccccc', '#dddddd'],
    })
    a.send('presence-refresh')
    await waitFor(() => worldOf(a).get(a.sessionId).studying === true)
    const me = worldOf(a).get(a.sessionId)
    expect(me.studyStartedAt).toBe(1_700_000_000_000)
    expect(me.nickname).toBe('새이름')
    expect(Array.from(me.colors)[0]).toBe('#aaaaaa')
  })

  it('1초 안에 연달아 요청해도 마지막 상태가 나중에 반영된다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    seed(1, { studying: true, study_started_at: 1_700_000_000_000 })
    a.send('presence-refresh')
    await waitFor(() => worldOf(a).get(a.sessionId).studying === true)
    seed(1, { studying: false })
    a.send('presence-refresh')
    await waitFor(() => worldOf(a).get(a.sessionId).studying === false, 3000)
    expect(worldOf(a).get(a.sessionId).studyStartedAt).toBe(0)
  })

  it('조회 중에 요청이 오면 끝난 뒤 다시 조회한다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    seed(1, { studying: true })
    a.send('presence-refresh')
    seed(1, { studying: false })
    a.send('presence-refresh')
    a.send('presence-refresh')
    await new Promise((resolve) => setTimeout(resolve, 1500))
    expect(worldOf(a).get(a.sessionId).studying).toBe(false)
  })

  it('클라이언트가 보낸 값은 믿지 않는다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(a).size === 1)
    a.send('presence-refresh', { studying: true, nickname: 'hacker' })
    await new Promise((resolve) => setTimeout(resolve, 200))
    const me = worldOf(a).get(a.sessionId)
    expect(me.studying).toBe(false)
    expect(me.nickname).toBe('user1')
  })
})

describe('재접속', () => {
  it('끊기면 SDK가 자동으로 돌아오고 같은 자리를 유지한다', async () => {
    seed(1)
    seed(2)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    a.send('move', { x: SPAWN.x + 20, y: SPAWN.y, facing: 'right', moving: false })
    await waitFor(() => worldOf(b).get(a.sessionId)?.x === SPAWN.x + 20)

    a.reconnection.minUptime = 0
    let reconnected = false
    a.onReconnect(() => {
      reconnected = true
    })
    const sessionId = a.sessionId
    const serverRoom = server.getRoomById(a.roomId)
    const serverClient = serverRoom.clients.find((client) => client.sessionId === sessionId)!
    const socket = serverClient.ref as unknown as { terminate: () => void }
    socket.terminate()
    await waitFor(() => reconnected, 8000)

    expect(a.sessionId).toBe(sessionId)
    expect(worldOf(b).size).toBe(2)
    expect(worldOf(b).get(sessionId).x).toBe(SPAWN.x + 20)
  })

  it('토큰을 들고 새로 연결해도(새로고침) 같은 자리를 돌려받는다', async () => {
    seed(1)
    seed(2)
    const sdk = login(1)
    const a = await sdk.joinOrCreate(ROOM_NAME)
    a.reconnection.enabled = false
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    a.send('move', { x: SPAWN.x + 20, y: SPAWN.y, facing: 'right', moving: false })
    await waitFor(() => worldOf(b).get(a.sessionId)?.x === SPAWN.x + 20)

    const token = a.reconnectionToken
    const sessionId = a.sessionId
    dropConnection(a)

    const back = track(await sdk.reconnect(token))
    expect(back.sessionId).toBe(sessionId)
    await waitFor(() => worldOf(back).size === 2)
    expect(worldOf(back).get(sessionId).x).toBe(SPAWN.x + 20)
  })

  it('끊긴 동안 같은 계정의 새 접속이 오면 옛 자리를 비우고 들어온다', async () => {
    seed(1)
    seed(2)
    const sdk = login(1)
    const a = await sdk.joinOrCreate(ROOM_NAME)
    a.reconnection.enabled = false
    const watcher = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(watcher).size === 2)
    const token = a.reconnectionToken
    const oldSessionId = a.sessionId
    dropConnection(a)
    await waitFor(() => !a.connection.isOpen)

    const fresh = track(await login(1).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(watcher).size === 2 && !worldOf(watcher).has(oldSessionId))

    expect(worldOf(watcher).has(fresh.sessionId)).toBe(true)
    await rejection(sdk.reconnect(token))
  })

  it('연결이 살아 있는 동안은 같은 계정의 새 접속을 거부한다', async () => {
    seed(1)
    const a = track(await login(1).joinOrCreate(ROOM_NAME))
    expect(await rejection(login(1).joinOrCreate(ROOM_NAME))).toContain('already-connected')
    expect(a.connection.isOpen).toBe(true)
  })

  it('재접속 시간 안에 돌아오지 않으면 자리가 정리된다', async () => {
    seed(1)
    seed(2)
    const a = await login(1).joinOrCreate(ROOM_NAME)
    a.reconnection.enabled = false
    const b = track(await login(2).joinOrCreate(ROOM_NAME))
    await waitFor(() => worldOf(b).size === 2)
    await a.leave()
    await waitFor(() => worldOf(b).size === 1)
  })
})

describe('방이 여러 개일 때', () => {
  const serverPlayers = (roomId: string) => {
    const room = server.getRoomById(roomId) as { state?: { players: Map<string, unknown> } } | undefined
    return room?.state?.players.size ?? 0
  }

  async function twoRooms() {
    const first = await matchMaker.createRoom(ROOM_NAME, {})
    const second = await matchMaker.createRoom(ROOM_NAME, {})
    return { first: first.roomId, second: second.roomId }
  }

  it('다른 방으로도 같은 계정은 두 번 들어가지 못한다', async () => {
    seed(1)
    const { first, second } = await twoRooms()
    track(await login(1).joinById(first))

    expect(await rejection(login(1).joinById(second))).toContain('already-connected')
  })

  it('자리를 비우면 다른 방으로 다시 들어갈 수 있다', async () => {
    seed(1)
    const { first, second } = await twoRooms()
    const a = await login(1).joinById(first)
    a.reconnection.enabled = false
    await a.leave()
    await waitFor(() => serverPlayers(first) === 0)

    track(await login(1).joinById(second))
  })

  it('끊긴 옛 세션이 다른 방에 있어도 새 접속이 밀어낸다', async () => {
    seed(1)
    const { first, second } = await twoRooms()
    const sdk = login(1)
    const a = await sdk.joinById(first)
    a.reconnection.enabled = false
    const token = a.reconnectionToken
    dropConnection(a)
    await waitFor(() => !a.connection.isOpen)

    const fresh = track(await login(1).joinById(second))
    await waitFor(() => serverPlayers(first) === 0)

    expect(fresh.roomId).toBe(second)
    await rejection(sdk.reconnect(token))
  })
})

describe('끊김과 공부 종료', () => {
  async function drop(uid: number) {
    seed(uid)
    const sdk = login(uid)
    const room = await sdk.joinOrCreate(ROOM_NAME)
    room.reconnection.enabled = false
    const token = room.reconnectionToken
    dropConnection(room)
    return { sdk, token }
  }

  it('연결이 끊기면 그 사용자의 공부 종료를 요청한다', async () => {
    const { sdk, token } = await drop(1)

    await waitFor(() => stopCalls.length === 1)
    expect(stopCalls).toEqual([1])
    track(await sdk.reconnect(token))
  })

  it('종료 요청이 끝난 뒤에 다시 연결한 쪽에 study-sync를 보낸다', async () => {
    let finish = () => {}
    stopBehavior = () => new Promise<void>((resolve) => (finish = resolve))
    const { sdk, token } = await drop(1)
    await waitFor(() => stopCalls.length === 1)

    const back = track(await sdk.reconnect(token))
    let synced = 0
    back.onMessage(MSG_STUDY_SYNC, () => synced++)
    await new Promise((resolve) => setTimeout(resolve, 200))
    expect(synced).toBe(0)

    finish()
    await waitFor(() => synced === 1)
  })

  it('종료 요청이 실패해도 한 번만 시도하고 다시 연결된다', async () => {
    stopBehavior = async () => {
      throw new ApiError(0, 'down')
    }
    const { sdk, token } = await drop(1)
    await waitFor(() => stopCalls.length === 1)

    const back = track(await sdk.reconnect(token))
    let synced = 0
    back.onMessage(MSG_STUDY_SYNC, () => synced++)
    await waitFor(() => synced === 1)
    expect(stopCalls).toEqual([1])
  })

  it('스스로 나가면 종료를 요청하지 않는다', async () => {
    seed(1)
    const room = await login(1).joinOrCreate(ROOM_NAME)
    await room.leave()
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(stopCalls).toEqual([])
  })

  it('거부된 두 번째 접속은 종료를 요청하지 않는다', async () => {
    seed(1)
    track(await login(1).joinOrCreate(ROOM_NAME))
    await rejection(login(1).joinOrCreate(ROOM_NAME))
    await new Promise((resolve) => setTimeout(resolve, 100))

    expect(stopCalls).toEqual([])
  })
})
