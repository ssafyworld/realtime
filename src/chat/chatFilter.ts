import { BADWORD_TIMEOUT_MS } from '../constants.ts'

/** 채팅을 막을지 판단한다. 점수를 못 얻으면(장애·타임아웃) 통과시킨다(fail-open). */
export interface ChatFilter {
  isBlocked(text: string): Promise<boolean>
}

export const passThroughFilter: ChatFilter = { isBlocked: async () => false }

export function createBadwordFilter(baseUrl: string, blockThreshold: number, timeoutMs = BADWORD_TIMEOUT_MS): ChatFilter {
  return {
    async isBlocked(text) {
      try {
        const response = await fetch(`${baseUrl}/v1/score`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!response.ok) throw new Error(`badword 응답 ${response.status}`)
        const body = (await response.json()) as { score?: unknown }
        if (typeof body.score !== 'number' || !Number.isFinite(body.score)) throw new Error('badword 응답 형식이 올바르지 않습니다')
        return body.score >= blockThreshold
      } catch (error) {
        console.error('욕설 점수 조회 실패, 통과 처리', (error as Error).message)
        return false
      }
    },
  }
}
