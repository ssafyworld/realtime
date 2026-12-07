import { createServer as createHttpServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { createBadwordFilter } from '../src/chat/chatFilter.ts'

let http: Server | undefined

async function serve(handler: (body: string, respond: (status: number, json: unknown) => void) => void) {
  http = createHttpServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => (body += chunk))
    request.on('end', () => handler(body, (status, json) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))))
  })
  await new Promise<void>((resolve) => http!.listen(0, '127.0.0.1', resolve))
  return `http://127.0.0.1:${(http.address() as AddressInfo).port}`
}

afterEach(async () => {
  vi.restoreAllMocks()
  await new Promise<void>((resolve) => (http ? http.close(() => resolve()) : resolve()))
  http = undefined
})

describe('createBadwordFilter', () => {
  it('임계값을 보내고 서버가 가린 문장을 돌려준다', async () => {
    const requests: unknown[] = []
    const url = await serve((body, respond) => {
      requests.push(JSON.parse(body))
      respond(200, { score: 0.99, masked: '** 뭐해' })
    })
    expect(await createBadwordFilter(url, 0.95).mask('욕설 뭐해')).toBe('** 뭐해')
    expect(requests).toEqual([{ text: '욕설 뭐해', threshold: 0.95 }])
  })

  it('모델 서버가 느리면 타임아웃 후 원문을 준다(fail-open)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const url = await serve(() => undefined)
    const start = Date.now()
    expect(await createBadwordFilter(url, 0.95, 50).mask('원문')).toBe('원문')
    expect(Date.now() - start).toBeLessThan(500)
  })

  it('5xx·연결 불가·형식 오류·글자 수가 다른 응답이면 원문을 준다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const url = await serve((_body, respond) => respond(503, { detail: 'down' }))
    expect(await createBadwordFilter(url, 0.95).mask('원문')).toBe('원문')
    await new Promise<void>((resolve) => http!.close(() => resolve()))
    http = undefined
    expect(await createBadwordFilter(url, 0.95).mask('원문')).toBe('원문')
    const bad = await serve((body, respond) => respond(200, { masked: JSON.parse(body).text === 'a' ? 1 : '*' }))
    expect(await createBadwordFilter(bad, 0.95).mask('a')).toBe('a')
    expect(await createBadwordFilter(bad, 0.95).mask('원문')).toBe('원문')
  })
})

describe('warmup', () => {
  it('서로 다른 문장을 동시에 parallel개 보내고 성공하면 true를 준다', async () => {
    const texts: string[] = []
    const url = await serve((body, respond) => {
      texts.push(JSON.parse(body).text)
      respond(200, { masked: JSON.parse(body).text })
    })
    const filter = createBadwordFilter(url, 0.95, 200, { parallel: 6, attempts: 2, retryDelayMs: 10 })
    expect(await filter.warmup!()).toBe(true)
    expect(texts).toHaveLength(6)
    expect(new Set(texts).size).toBe(6)
  })

  it('처음엔 실패해도 재시도해서 성공하면 true를 준다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    let calls = 0
    const url = await serve((body, respond) => (++calls <= 3 ? respond(503, { detail: 'booting' }) : respond(200, { masked: JSON.parse(body).text })))
    const filter = createBadwordFilter(url, 0.95, 200, { parallel: 3, attempts: 3, retryDelayMs: 10 })
    expect(await filter.warmup!()).toBe(true)
    expect(calls).toBe(6)
  })

  it('끝내 실패하면 false를 주고 던지지 않는다', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const url = await serve((_body, respond) => respond(503, { detail: 'down' }))
    const filter = createBadwordFilter(url, 0.95, 200, { parallel: 2, attempts: 2, retryDelayMs: 10 })
    expect(await filter.warmup!()).toBe(false)
  })
})
