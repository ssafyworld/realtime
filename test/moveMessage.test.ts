import { describe, expect, it } from 'vitest'

import { parseMove } from '../src/movement/moveMessage.ts'

describe('parseMove', () => {
  it('정상 메시지를 통과시킨다', () => {
    expect(parseMove({ x: 1, y: 2, facing: 'left', moving: true })).toEqual({ x: 1, y: 2, facing: 'left', moving: true })
  })

  it('잘못된 형식은 null이다', () => {
    const bad = [
      null,
      'x',
      {},
      { x: '1', y: 2, facing: 'left', moving: true },
      { x: Number.NaN, y: 2, facing: 'left', moving: true },
      { x: Number.POSITIVE_INFINITY, y: 2, facing: 'left', moving: true },
      { x: 1, y: 2, facing: 'up', moving: true },
      { x: 1, y: 2, facing: 'left', moving: 'yes' },
    ]
    for (const message of bad) expect(parseMove(message)).toBeNull()
  })
})
