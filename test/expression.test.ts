import { describe, expect, it } from 'vitest'

import { EXPRESSIONS } from '../src/constants.ts'
import { toExpression } from '../src/expression/expression.ts'

describe('toExpression', () => {
  it('허용된 표정은 그대로 돌려준다', () => {
    for (const expression of EXPRESSIONS) expect(toExpression(expression)).toBe(expression)
  })

  it('목록에 없는 값은 기본 표정이 된다', () => {
    expect(toExpression('evil')).toBe('default')
    expect(toExpression('')).toBe('default')
    expect(toExpression('Smile')).toBe('default')
  })

  it('문자열이 아니면 기본 표정이 된다', () => {
    expect(toExpression(null)).toBe('default')
    expect(toExpression(undefined)).toBe('default')
    expect(toExpression(1)).toBe('default')
    expect(toExpression({ expression: 'smile' })).toBe('default')
    expect(toExpression(['smile'])).toBe('default')
  })

  it('Object 프로토타입 이름은 기본 표정이 된다', () => {
    expect(toExpression('toString')).toBe('default')
    expect(toExpression('__proto__')).toBe('default')
  })
})
