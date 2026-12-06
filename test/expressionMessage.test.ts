import { describe, expect, it } from 'vitest'

import { EXPRESSIONS } from '../src/constants.ts'
import { parseExpression } from '../src/expression/expressionMessage.ts'

describe('parseExpression', () => {
  it('허용된 표정은 그대로 받는다', () => {
    for (const expression of EXPRESSIONS) expect(parseExpression({ expression })).toBe(expression)
  })

  it('목록에 없는 값은 거부한다', () => {
    expect(parseExpression({ expression: 'evil' })).toBeNull()
    expect(parseExpression({ expression: '' })).toBeNull()
    expect(parseExpression({ expression: 'Smile' })).toBeNull()
  })

  it('형식이 틀리면 거부한다', () => {
    expect(parseExpression(null)).toBeNull()
    expect(parseExpression('smile')).toBeNull()
    expect(parseExpression({})).toBeNull()
    expect(parseExpression({ expression: 1 })).toBeNull()
    expect(parseExpression({ expression: ['smile'] })).toBeNull()
  })

  it('Object 프로토타입 이름은 거부한다', () => {
    expect(parseExpression({ expression: 'toString' })).toBeNull()
    expect(parseExpression({ expression: '__proto__' })).toBeNull()
  })
})
