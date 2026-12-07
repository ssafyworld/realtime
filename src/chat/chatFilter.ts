import { BADWORD_TIMEOUT_MS } from '../constants.ts'

/** 비속어를 '*'로 가린 문장을 돌려준다. 모델 서버를 못 쓰면(장애·타임아웃) 원문을 그대로 준다(fail-open). */
export interface ChatFilter {
  mask(text: string): Promise<string>
  /** 모델 서버의 워커별 첫 요청 지연(콜드 스타트)을 미리 치른다. 성공하면 true. */
  warmup?(): Promise<boolean>
}

export const passThroughFilter: ChatFilter = { mask: async (text) => text }

export type WarmupOptions = {
  /** 동시에 보낼 요청 수. 워커 수보다 넉넉해야 모든 워커에 하나씩 닿는다. */
  parallel: number
  /** 전부 성공할 때까지 시도할 최대 횟수. 모델 서버가 늦게 뜨는 경우를 위해 재시도한다. */
  attempts: number
  retryDelayMs: number
  timeoutMs: number
}

const DEFAULT_WARMUP: WarmupOptions = { parallel: 16, attempts: 5, retryDelayMs: 3000, timeoutMs: 5000 }

async function fetchMasked(baseUrl: string, text: string, threshold: number, timeoutMs: number): Promise<string> {
  const response = await fetch(`${baseUrl}/v1/mask`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text, threshold }),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`badword 응답 ${response.status}`)
  const { masked } = (await response.json()) as { masked?: unknown }
  // 가리기는 글자 수를 바꾸지 않는다. 다르면 믿지 않는다.
  if (typeof masked !== 'string' || Array.from(masked).length !== Array.from(text).length) {
    throw new Error('badword 응답 형식이 올바르지 않습니다')
  }
  return masked
}

export function createBadwordFilter(
  baseUrl: string,
  threshold: number,
  timeoutMs = BADWORD_TIMEOUT_MS,
  warmupOptions: Partial<WarmupOptions> = {},
): ChatFilter {
  const warm = { ...DEFAULT_WARMUP, ...warmupOptions }
  return {
    async mask(text) {
      try {
        return await fetchMasked(baseUrl, text, threshold, timeoutMs)
      } catch (error) {
        console.error('비속어 마스킹 실패, 원문 전달', (error as Error).message)
        return text
      }
    },

    async warmup() {
      for (let attempt = 1; attempt <= warm.attempts; attempt++) {
        // 같은 문장은 캐시에 걸려 추론을 건너뛰므로 요청마다 다른 문장을 쓴다.
        const results = await Promise.allSettled(
          Array.from({ length: warm.parallel }, (_, i) => fetchMasked(baseUrl, `워밍업 ${Date.now()} ${attempt}-${i}`, threshold, warm.timeoutMs)),
        )
        if (results.every((r) => r.status === 'fulfilled')) return true
        if (attempt < warm.attempts) await new Promise((resolve) => setTimeout(resolve, warm.retryDelayMs))
      }
      console.error('욕설 점수 API 워밍업 실패, 첫 요청이 느릴 수 있습니다')
      return false
    },
  }
}
