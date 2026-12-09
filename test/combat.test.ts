import { describe, expect, it } from 'vitest'

import { attackTarget, robTarget, type Combatant } from '../src/survival/combat.ts'
import { arenaWith } from './arena.ts'

const at = (x: number, y: number, extra: Partial<Combatant> = {}): Combatant => ({
  x,
  y,
  facing: 'right',
  stunnedUntil: 0,
  ...extra,
})

const arena = arenaWith()
const self = at(500, 500)
const target = (others: Array<[string, Combatant]>, me = self) =>
  attackTarget('me', me, [['me', me], ...others], arena)

describe('공격 대상', () => {
  it('바라보는 쪽에서 가장 가까운 한 명을 고른다', () => {
    expect(target([['far', at(570, 500)], ['near', at(530, 500)]])).toBe('near')
  })

  it('등 뒤는 맞지 않는다', () => {
    expect(target([['back', at(470, 500)]])).toBeNull()
    expect(target([['back', at(470, 500)]], at(500, 500, { facing: 'left' }))).toBe('back')
  })

  it('사거리 밖은 맞지 않는다', () => {
    expect(target([['x', at(581, 500)]])).toBeNull()
    expect(target([['y', at(520, 541)]])).toBeNull()
  })

  it('기절한 사람은 건너뛴다', () => {
    expect(target([['stunned', at(520, 500, { stunnedUntil: 1 })], ['awake', at(560, 500)]])).toBe('awake')
  })

  it('벽 너머는 맞지 않는다', () => {
    const walled = arenaWith([[11, 11]])
    expect(attackTarget('me', at(480, 500), [['other', at(550, 500)]], walled)).toBeNull()
  })
})

describe('뺏기 대상', () => {
  const stunned = (x: number, y: number) => at(x, y, { stunnedUntil: 1 })

  it('방향과 상관없이 가장 가까운 기절자를 고른다', () => {
    expect(robTarget('me', self, [['far', stunned(570, 500)], ['back', stunned(470, 500)]], arena)).toBe('back')
  })

  it('기절하지 않은 사람과 자신은 고르지 않는다', () => {
    expect(robTarget('me', self, [['me', stunned(500, 500)], ['awake', at(520, 500)]], arena)).toBeNull()
  })

  it('벽 너머의 가까운 사람 대신 보이는 사람을 고른다', () => {
    const walled = arenaWith([[11, 11]])
    const others: Array<[string, Combatant]> = [
      ['hidden', stunned(550, 500)],
      ['visible', stunned(410, 500)],
    ]
    expect(robTarget('me', at(480, 500), others, walled)).toBe('visible')
  })
})
