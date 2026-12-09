import { matchMaker } from '@colyseus/core'
import { ColyseusSDK, type Room } from '@colyseus/sdk'
import { ColyseusTestServer } from '@colyseus/testing'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { ApiError, type ApiClient } from '../src/api/apiClient.ts'
import type { PhaseWindow } from '../src/gameTime/gameTime.ts'
import { createServer } from '../src/server.ts'
import type { MatchSlot } from '../src/survival/schedule.ts'
import { arenaWith } from './arena.ts'
import { fakeMatchRecord } from './fakeMatchRecord.ts'

const ORIGIN = 'http://localhost:5173'
const PORT = 2569
const ENDPOINT = `ws://localhost:${PORT}`
const RULES = { joinWindowMs: 900, stunMs: 1800, cooldownMs: 60, stealMs: 600, minPlayers: 2, maxPlayers: 3 }

const record = fakeMatchRecord()
const steals: Array<[number, number]> = []
const forfeits: number[] = []
const stopped: number[] = []
let stealFails = false
let studyGate: Promise<void> = Promise.resolve()
let markedAtStop: boolean[] = []
let spawns: Array<{ x: number; y: number }> = []
const idle = (): MatchSlot => ({ startedAt: 0, endsAt: 0, nextStartsAt: Date.now() + 3_600_000 })
let current: MatchSlot = idle()

const gameTime: PhaseWindow = { phase: 'day', startedAt: 1000, endsAt: Date.now() + 3_600_000 }

const api: ApiClient = {
  async fetchMe(cookie) {
    const match = /uid=(\d+)/.exec(cookie)
    if (!match) throw new ApiError(403, 'forbidden')
    return { id: Number(match[1]) }
  },
  async fetchPresence(userId) {
    return {
      id: userId,
      nickname: `user${userId}`,
      avatar_colors: ['#111111', '#222222', '#333333', '#444444'],
      expression: 'default',
      equipment: { hat: null, glasses: null, top: null, weapon: 'club' },
      studying: false,
      study_started_at: null,
    }
  },
  async stopStudy(userId) {
    stopped.push(userId)
    markedAtStop.push(record.inSurvival.has(userId))
    await studyGate
    return { stopped: true }
  },
  async steal(thiefId, victimId) {
    if (stealFails) throw new ApiError(0, 'down')
    steals.push([thiefId, victimId])
    return {
      amount_ms: 1000,
      thief: { balance_ms: 5000, debt_ms: 0, steal_seq: 3 },
      victim: { balance_ms: 9000, debt_ms: 0, steal_seq: 7 },
    }
  },
  async forfeit(userId) {
    forfeits.push(userId)
    return { balance_ms: 0, debt_ms: 1 }
  },
}

const arena = arenaWith()
let server: ColyseusTestServer
let open: Room[] = []

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(condition: () => boolean, timeoutMs = 3000) {
  const start = Date.now()
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timeout')
    await sleep(10)
  }
}

function login(uid: number) {
  return new ColyseusSDK(ENDPOINT, { headers: { origin: ORIGIN, cookie: `uid=${uid}` } })
}

function startMatch(length = 60_000) {
  const startedAt = Date.now()
  current = { startedAt, endsAt: startedAt + length, nextStartsAt: startedAt + 3_600_000 }
  return startedAt
}

async function join(uid: number, match = current.startedAt) {
  await record.invite(match, uid, 1000)
  const room = await login(uid).joinOrCreate<any>('survival', { match })
  room.reconnection.enabled = false
  const messages: Array<[string, any]> = []
  room.onMessage('*', (type, payload) => messages.push([String(type), payload]))
  open.push(room)
  return Object.assign(room, { messages })
}

type Joined = Awaited<ReturnType<typeof join>>

const me = (room: Joined) => room.state.players?.get(room.sessionId)
const seen = (room: Joined, type: string) => room.messages.some(([name]) => name === type)

async function duel(length?: number) {
  const match = startMatch(length)
  spawns = [
    { x: 500, y: 500 },
    { x: 550, y: 500 },
  ]
  const attacker = await join(1)
  const victim = await join(2)
  await waitFor(() => attacker.state.phase === 'fighting' && victim.state.phase === 'fighting')
  return { match, attacker, victim }
}

const hitsOn = (room: Joined) =>
  room.messages.filter(([name, payload]) => name === 'hit' && payload.target === room.sessionId).length

async function follow(attacker: Joined, victim: Joined) {
  const x = attacker.state.players.get(victim.sessionId).x - 50
  attacker.send('move', { x, y: 500, facing: 'right', moving: false, knockSeq: hitsOn(attacker) })
  await waitFor(() => me(attacker).x === x)
}

async function knockDown(attacker: Joined, victim: Joined) {
  for (let attempt = 0; attempt < 20 && !(me(victim).stunnedUntil > 0); attempt++) {
    await follow(attacker, victim)
    attacker.send('attack')
    await sleep(RULES.cooldownMs + 60)
  }
  await waitFor(() => me(victim).stunnedUntil > 0 && me(attacker) !== undefined)
  await follow(attacker, victim)
}

async function startSteal(thief: Joined, victim: Joined) {
  thief.send('steal')
  await waitFor(() => me(thief).stealTarget === victim.sessionId)
}

beforeAll(async () => {
  const gameServer = createServer({
    api,
    chatHistory: { append: async () => undefined, recent: async () => [] },
    channelLock: { claim: async () => 1, renew: async () => true, release: async () => undefined },
    allowedOrigins: [ORIGIN],
    spawn: { x: 840, y: 840 },
    record,
    serviceToken: 'test-token',
    rules: RULES,
    phase: () => gameTime,
    schedule: () => current,
    arena: { ...arena, randomSpawn: () => spawns.shift() ?? { x: 200, y: 200 } },
    gracefullyShutdown: false,
  })
  await gameServer.listen(PORT)
  server = new ColyseusTestServer(gameServer)
})

afterAll(async () => {
  await server.shutdown()
})

beforeEach(() => {
  steals.length = 0
  forfeits.length = 0
  stopped.length = 0
  stealFails = false
  studyGate = Promise.resolve()
  markedAtStop = []
  spawns = []
  record.invited.clear()
  record.left.clear()
})

afterEach(async () => {
  current = idle()
  await matchMaker.disconnectAll()
  await sleep(100)
  record.inSurvival.clear()
  open = []
})

describe('서바이벌 입장', () => {
  it('수락하지 않은 사람은 들어올 수 없다', async () => {
    const match = startMatch()
    await expect(login(9).joinOrCreate('survival', { match })).rejects.toThrow('survival-not-invited')
  })

  it('입장 시간이 지나면 들어올 수 없다', async () => {
    const match = startMatch()
    await record.invite(match, 1, 10)
    await sleep(RULES.joinWindowMs + 20)
    await expect(login(1).joinOrCreate('survival', { match })).rejects.toThrow('survival-closed')
  })

  it('들어오면 공부를 끝내고 하트 5칸으로 시작한다', async () => {
    startMatch()
    const room = await join(1)
    await waitFor(() => me(room) !== undefined)
    expect(me(room).hearts).toBe(5)
    expect(me(room).weapon).toBe('club')
    expect(stopped).toEqual([1])
    expect(record.inSurvival.has(1)).toBe(true)
  })

  it('동시에 들어와도 방은 하나다', async () => {
    startMatch()
    const rooms = await Promise.all([join(1), join(2), join(3)])
    expect(new Set(rooms.map((room) => room.roomId)).size).toBe(1)
  })

  it('같은 사람의 두 번째 접속은 거절하고 첫 접속에는 영향이 없다', async () => {
    const match = startMatch()
    const room = await join(1)
    await expect(login(1).joinOrCreate('survival', { match })).rejects.toThrow()
    await sleep(50)
    expect(record.inSurvival.has(1)).toBe(true)
    expect(record.left.size).toBe(0)
    expect(room.state.players.size).toBe(1)
  })

  it('인원이 모자라면 이번 밤을 취소하고 아무것도 차감하지 않는다', async () => {
    startMatch()
    const room = await join(1)
    await waitFor(() => seen(room, 'survival-cancelled'))
    await waitFor(() => !record.inSurvival.has(1))
    expect(forfeits).toEqual([])
    expect(record.left.size).toBe(0)
  })
})

describe('서바이벌 입장 경계', () => {
  async function reserve(uid: number, match: number): Promise<any> {
    const response = await fetch(`http://localhost:${PORT}/matchmake/joinOrCreate/survival`, {
      method: 'POST',
      headers: { origin: ORIGIN, cookie: `uid=${uid}`, 'content-type': 'application/json' },
      body: JSON.stringify({ match }),
    })
    return response.json()
  }

  it('미리 잡아 둔 자리로도 나간 사람은 다시 못 들어온다', async () => {
    const match = startMatch()
    await record.invite(match, 1, 10)
    const first = await reserve(1, match)
    const second = await reserve(1, match)
    const room = await login(1).consumeSeatReservation(first)
    room.reconnection.enabled = false
    await room.leave()
    await waitFor(() => record.left.has(`${match}:1`) && !record.inSurvival.has(1))
    await expect(login(1).consumeSeatReservation(second)).rejects.toThrow('survival-left')
  })

  it('입장 처리 중에 밤이 취소되면 서바이벌 표시와 잠금을 남기지 않는다', async () => {
    let release = () => undefined as void
    studyGate = new Promise<void>((resolve) => (release = resolve))
    startMatch()
    join(1).catch(() => undefined)
    await waitFor(() => stopped.length === 1)
    await sleep(RULES.joinWindowMs + 100)
    release()
    await sleep(100)
    expect(record.inSurvival.has(1)).toBe(false)
    current = idle()
    const world = await login(1).joinOrCreate('world')
    open.push(world)
  })
})

describe('서바이벌 입장 중', () => {
  it('서바이벌 표시를 먼저 남기고 공부를 끝낸다', async () => {
    startMatch()
    await join(1)
    expect(markedAtStop).toEqual([true])
  })

  it('입장 처리 중에 끊기면 입장하지 않은 것으로 본다', async () => {
    let release = () => undefined as void
    studyGate = new Promise<void>((resolve) => (release = resolve))
    const match = startMatch()
    join(1).catch(() => undefined)
    await waitFor(() => stopped.length === 1)
    matchMaker.getLocalRoomById(`survival-${match}`).clients.at(0)!.leave()
    await sleep(100)
    release()
    await sleep(100)
    expect(record.left.size).toBe(0)
    expect(record.inSurvival.has(1)).toBe(false)
    const again = await join(1)
    await waitFor(() => me(again) !== undefined)
  })
})

describe('서바이벌 전투', () => {
  it('한 대에 하트 1칸이고 공격에는 쿨다운이 있다', async () => {
    const { attacker, victim } = await duel()
    attacker.send('attack')
    attacker.send('attack')
    await waitFor(() => me(victim).hearts === 4)
    await sleep(30)
    expect(me(victim).hearts).toBe(4)
  })

  it('맞으면 때린 방향으로 밀리고 방 전체에 알린다', async () => {
    const { attacker, victim } = await duel()
    attacker.send('attack')
    await waitFor(() => seen(attacker, 'hit') && seen(victim, 'hit'))
    const expected = { attacker: attacker.sessionId, target: victim.sessionId, x: 582, y: 500, knockSeq: 1 }
    expect(attacker.messages.find(([name]) => name === 'hit')?.[1]).toEqual(expected)
    expect(me(victim).x).toBe(582)
  })

  it('넉백 전에 보낸 이동은 버려서 밀린 위치를 지킨다', async () => {
    const { attacker, victim } = await duel()
    attacker.send('attack')
    await waitFor(() => seen(victim, 'hit'))
    victim.send('move', { x: 555, y: 500, facing: 'left', moving: true, knockSeq: 0 })
    await sleep(100)
    expect(me(victim).x).toBe(582)
    expect(seen(victim, 'correction')).toBe(false)
    victim.send('move', { x: 590, y: 500, facing: 'right', moving: true, knockSeq: 1 })
    await waitFor(() => me(victim).x === 590)
  })

  it('하트가 다 떨어지면 기절하고 움직이지 못하며 풀리면 3칸이 된다', async () => {
    const { attacker, victim } = await duel()
    await knockDown(attacker, victim)
    victim.send('move', { x: 720, y: 500, facing: 'left', moving: true, knockSeq: hitsOn(victim) })
    await waitFor(() => seen(victim, 'correction'))
    expect(me(victim).x).toBe(550 + 5 * 32)
    await waitFor(() => me(victim).stunnedUntil === 0)
    expect(me(victim).hearts).toBe(3)
  })

  it('로딩이 끝나면 시간을 뺏고 양쪽에 알린다', async () => {
    const { attacker, victim } = await duel()
    await knockDown(attacker, victim)
    await startSteal(attacker, victim)
    await waitFor(() => seen(attacker, 'steal-success') && seen(victim, 'robbed'))
    expect(steals).toEqual([[1, 2]])
    const balanceOf = (room: Joined, type: string) => room.messages.find(([name]) => name === type)?.[1].balance
    expect(balanceOf(attacker, 'steal-success')).toEqual({ balance_ms: 5000, debt_ms: 0, steal_seq: 3 })
    expect(balanceOf(victim, 'robbed')).toEqual({ balance_ms: 9000, debt_ms: 0, steal_seq: 7 })
  })

  it('저장에 실패하면 실패를 알린다', async () => {
    stealFails = true
    const { attacker, victim } = await duel()
    await knockDown(attacker, victim)
    await startSteal(attacker, victim)
    await waitFor(() => seen(attacker, 'steal-failed'))
    expect(seen(victim, 'robbed')).toBe(false)
  })

  it.each([
    ['움직이면', (thief: Joined) => thief.send('move', { x: me(thief).x + 5, y: 500, facing: 'right', moving: true })],
    ['공격하면', (thief: Joined) => thief.send('attack')],
  ])('뺏는 사람이 %s 끊긴다', async (_name, interrupt) => {
    const { attacker, victim } = await duel()
    await knockDown(attacker, victim)
    await startSteal(attacker, victim)
    interrupt(attacker)
    await waitFor(() => me(attacker).stealTarget === '')
    await sleep(RULES.stealMs + 50)
    expect(steals).toEqual([])
  })

  it('뺏는 중에 맞으면 끊긴다', async () => {
    startMatch()
    spawns = [
      { x: 500, y: 500 },
      { x: 550, y: 500 },
      { x: 440, y: 500 },
    ]
    const thief = await join(1)
    const victim = await join(2)
    const third = await join(3)
    await waitFor(() => third.state.phase === 'fighting' && thief.state.phase === 'fighting')
    await knockDown(thief, victim)
    const behind = me(thief).x - 60
    third.send('move', { x: behind, y: 500, facing: 'right', moving: false })
    await waitFor(() => me(third).x === behind)
    await startSteal(thief, victim)
    third.send('attack')
    await waitFor(() => me(thief).stealTarget === '')
    expect(me(thief).hearts).toBe(4)
    await sleep(RULES.stealMs + 50)
    expect(steals).toEqual([])
  })

  it('기절이 먼저 풀리면 끊긴다', async () => {
    const { attacker, victim } = await duel()
    await knockDown(attacker, victim)
    await sleep(me(victim).stunnedUntil - Date.now() - 300)
    await startSteal(attacker, victim)
    await waitFor(() => me(attacker).stealTarget === '')
    await sleep(RULES.stealMs)
    expect(steals).toEqual([])
  })

  it('판이 끝나면 뺏기가 끊기고 아무도 차감하지 않는다', async () => {
    const { match, attacker, victim } = await duel(2800)
    await knockDown(attacker, victim)
    await sleep(match + 2500 - Date.now())
    await startSteal(attacker, victim)
    await waitFor(() => seen(attacker, 'survival-ended') && seen(victim, 'survival-ended'))
    await sleep(RULES.stealMs + 50)
    expect(steals).toEqual([])
    expect(forfeits).toEqual([])
  })
})

describe('서바이벌 이탈', () => {
  it('전투 중에 나가면 차감하고 같은 판에는 다시 못 들어온다', async () => {
    const { match, victim } = await duel()
    await victim.leave()
    await waitFor(() => forfeits.length === 1)
    expect(forfeits).toEqual([2])
    await expect(login(2).joinOrCreate('survival', { match })).rejects.toThrow()
    expect(record.left.has(`${match}:2`)).toBe(true)
  })

  it('끊긴 것도 이탈이다', async () => {
    const { victim } = await duel()
    victim.connection.close()
    await waitFor(() => forfeits.length === 1)
  })

  it('전투 전에 나가면 재입장만 막는다', async () => {
    const match = startMatch()
    const room = await join(1)
    await room.leave()
    await waitFor(() => record.left.has(`${match}:1`))
    expect(forfeits).toEqual([])
  })

  it('서버가 내려가면서 끊으면 차감하지 않는다', async () => {
    const { match } = await duel()
    const room = matchMaker.getLocalRoomById(`survival-${match}`)
    room.onBeforeShutdown()
    await waitFor(() => record.inSurvival.size === 0)
    expect(forfeits).toEqual([])
    expect(record.left.size).toBe(0)
  })
})

describe('내부 서바이벌 조회', () => {
  const get = (userId: number, token?: string) =>
    fetch(`http://localhost:${PORT}/internal/survival/users/${userId}`, {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    })

  it('토큰이 없거나 틀리면 거절한다', async () => {
    expect((await get(1)).status).toBe(401)
    expect((await get(1, 'wrong')).status).toBe(401)
  })

  it('서바이벌 중인지 알려준다', async () => {
    startMatch()
    await join(1)
    expect(await (await get(1, 'test-token')).json()).toEqual({ in_survival: true })
    expect(await (await get(2, 'test-token')).json()).toEqual({ in_survival: false })
  })
})

describe('게임 시간', () => {
  it('서바이벌 방에도 일반 맵의 게임 시간을 알려준다', async () => {
    startMatch()
    const room = await join(1)
    await waitFor(() => room.state.timePhase === gameTime.phase)
    expect(room.state.timePhaseEndsAt).toBe(gameTime.endsAt)
  })
})

describe('초대', () => {
  async function world(uid: number) {
    const room = await login(uid).joinOrCreate<any>('world')
    room.reconnection.enabled = false
    const messages: Array<[string, any]> = []
    room.onMessage('*', (type, payload) => messages.push([String(type), payload]))
    open.push(room)
    return Object.assign(room, { messages })
  }

  const payload = (room: Joined, type: string) => room.messages.find(([name]) => name === type)?.[1]

  it('접속하면 다음 판의 참가 여부를 알려주고 수락하면 기록한다', async () => {
    const match = Date.now() + 3_000_000
    current = { ...idle(), nextStartsAt: match }
    const room = await world(1)
    await waitFor(() => payload(room, 'survival-invite') !== undefined)
    expect(payload(room, 'survival-invite')).toEqual({ match, accepted: false })
    room.send('survival-accept')
    await waitFor(() => payload(room, 'survival-accepted') !== undefined)
    expect(record.invited.has(`${match}:1`)).toBe(true)
  })

  it('정원이 차면 수락을 거절한다', async () => {
    const match = Date.now() + 60_000
    current = { ...idle(), nextStartsAt: match }
    for (const uid of [11, 12, 13]) await record.invite(match, uid, RULES.maxPlayers)
    const room = await world(1)
    room.send('survival-accept')
    await waitFor(() => payload(room, 'survival-rejected') !== undefined)
    expect(payload(room, 'survival-rejected')).toEqual({ reason: 'full' })
  })

  it('수락한 사람은 시작하면 이동 신호를 받는다', async () => {
    const match = startMatch()
    await record.invite(match, 1, 10)
    const accepted = await world(1)
    const other = await world(2)
    await waitFor(() => payload(accepted, 'survival-go') !== undefined)
    expect(payload(accepted, 'survival-go')).toEqual({ match })
    expect(payload(other, 'survival-go')).toBeUndefined()
  })

  it('판이 진행 중이어도 다음 판을 예약한다', async () => {
    const started = startMatch()
    const next = current.nextStartsAt
    const room = await world(1)
    room.send('survival-accept')
    await waitFor(() => payload(room, 'survival-accepted') !== undefined)
    expect(payload(room, 'survival-accepted')).toEqual({ match: next })
    expect(record.invited.has(`${started}:1`)).toBe(false)
  })

  it('불참하면 예약이 지워지고 정원 자리가 빈다', async () => {
    const match = Date.now() + 3_000_000
    current = { ...idle(), nextStartsAt: match }
    for (const uid of [11, 12]) await record.invite(match, uid, RULES.maxPlayers)
    const room = await world(1)
    room.send('survival-accept')
    await waitFor(() => record.invited.has(`${match}:1`))
    room.messages.length = 0
    room.send('survival-decline')
    await waitFor(() => payload(room, 'survival-invite') !== undefined)
    expect(payload(room, 'survival-invite')).toEqual({ match, accepted: false })
    expect(record.invited.has(`${match}:1`)).toBe(false)
    expect(await record.invite(match, 13, RULES.maxPlayers)).toBe(true)
  })

  it('참가 인원 수는 다른 방에도 바로 반영된다', async () => {
    const match = Date.now() + 3_000_000
    current = { ...idle(), nextStartsAt: match }
    await record.invite(match, 11, RULES.maxPlayers)
    const mine = await world(1)
    const other = await login(2).create<any>('world')
    other.reconnection.enabled = false
    open.push(Object.assign(other, { messages: [] }))
    expect(other.roomId).not.toBe(mine.roomId)
    await waitFor(() => other.state.survivalJoined === 1)
    mine.send('survival-accept')
    await waitFor(() => other.state.survivalJoined === 2)
    mine.send('survival-decline')
    await waitFor(() => other.state.survivalJoined === 1)
  })
})
