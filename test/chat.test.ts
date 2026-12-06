import { describe, expect, it } from 'vitest'

import { parseChat } from '../src/chat/chatMessage.ts'
import { allowChat } from '../src/chat/chatThrottle.ts'
import { CHAT_LIMIT_COUNT, CHAT_LIMIT_WINDOW_MS, CHAT_MAX_LENGTH } from '../src/constants.ts'

describe('allowChat', () => {
  it('창 안에서 정해진 횟수까지만 허용한다', () => {
    const stamps: number[] = []
    for (let i = 0; i < CHAT_LIMIT_COUNT; i++) expect(allowChat(stamps, i)).toBe(true)
    expect(allowChat(stamps, CHAT_LIMIT_COUNT)).toBe(false)
  })

  it('창이 지나면 다시 허용한다', () => {
    const stamps: number[] = []
    for (let i = 0; i < CHAT_LIMIT_COUNT; i++) allowChat(stamps, 0)
    expect(allowChat(stamps, CHAT_LIMIT_WINDOW_MS - 1)).toBe(false)
    expect(allowChat(stamps, CHAT_LIMIT_WINDOW_MS)).toBe(true)
  })

  it('거부된 시도는 횟수에 넣지 않는다', () => {
    const stamps: number[] = []
    for (let i = 0; i < CHAT_LIMIT_COUNT; i++) allowChat(stamps, 0)
    for (let i = 0; i < 20; i++) allowChat(stamps, 100)
    expect(stamps).toHaveLength(CHAT_LIMIT_COUNT)
  })
})

describe('parseChat', () => {
  it('정상 메시지는 앞뒤 공백을 지운다', () => {
    expect(parseChat({ text: '  안녕  ' })).toEqual({ ok: true, text: '안녕' })
  })

  it('제어 문자는 공백으로 바꾼다', () => {
    expect(parseChat({ text: 'a\nb\u0000c' })).toEqual({ ok: true, text: 'a b c' })
  })

  it('보이지 않는 서식 문자는 지운다', () => {
    expect(parseChat({ text: 'a\u200bb\u202ec\u2066d\ufeffe' })).toEqual({ ok: true, text: 'abcde' })
  })

  it('줄 구분 문자는 공백으로 바꾼다', () => {
    expect(parseChat({ text: 'a\u2028b\u2029c' })).toEqual({ ok: true, text: 'a b c' })
  })

  it('보이지 않는 문자만 있으면 빈 메시지로 거부한다', () => {
    expect(parseChat({ text: '\u200b\u200c\u202e' })).toEqual({ ok: false, reason: 'empty' })
  })

  it('길이는 코드 포인트 기준으로 센다', () => {
    expect(parseChat({ text: '😀'.repeat(CHAT_MAX_LENGTH) }).ok).toBe(true)
    expect(parseChat({ text: '😀'.repeat(CHAT_MAX_LENGTH + 1) })).toEqual({ ok: false, reason: 'too-long' })
  })

  it('빈 문자열을 거부한다', () => {
    expect(parseChat({ text: '   ' })).toEqual({ ok: false, reason: 'empty' })
  })

  it('길이 제한을 넘으면 거부한다', () => {
    expect(parseChat({ text: 'a'.repeat(CHAT_MAX_LENGTH + 1) })).toEqual({ ok: false, reason: 'too-long' })
    expect(parseChat({ text: 'a'.repeat(CHAT_MAX_LENGTH) }).ok).toBe(true)
  })

  it('형식이 틀리면 거부한다', () => {
    for (const bad of [null, undefined, 'hi', 1, {}, { text: 1 }]) {
      expect(parseChat(bad)).toEqual({ ok: false, reason: 'invalid' })
    }
  })
})
