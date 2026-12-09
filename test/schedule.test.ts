import { describe, expect, it } from 'vitest'

import { slotAt } from '../src/survival/schedule.ts'

const at = (time: string) => Date.parse(`2026-12-09T${time}Z`)

describe('서바이벌 일정', () => {
  it('매시 정각에 시작해 30분 뒤에 끝난다', () => {
    expect(slotAt(at('13:10:00.000'))).toEqual({
      startedAt: at('13:00:00.000'),
      endsAt: at('13:30:00.000'),
      nextStartsAt: at('14:00:00.000'),
    })
  })

  it('정각이 되면 바로 새 판이다', () => {
    expect(slotAt(at('13:59:59.999')).startedAt).toBe(at('13:00:00.000'))
    expect(slotAt(at('14:00:00.000')).startedAt).toBe(at('14:00:00.000'))
  })

  it('당긴 만큼 일정이 앞선다', () => {
    expect(slotAt(at('13:50:00.000'), 10 * 60_000).startedAt).toBe(at('13:50:00.000'))
  })
})
