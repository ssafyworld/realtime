import { EXPRESSIONS, type Expression } from '../constants.ts'

export function parseExpression(message: unknown): Expression | null {
  if (typeof message !== 'object' || message === null) return null
  const { expression } = message as Record<string, unknown>
  if (typeof expression !== 'string') return null
  return (EXPRESSIONS as readonly string[]).includes(expression) ? (expression as Expression) : null
}
