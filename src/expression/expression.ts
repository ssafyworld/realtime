import { EXPRESSIONS, type Expression } from '../constants.ts'

export function toExpression(value: unknown): Expression {
  return typeof value === 'string' && (EXPRESSIONS as readonly string[]).includes(value) ? (value as Expression) : 'default'
}
