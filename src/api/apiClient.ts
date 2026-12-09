import { API_TIMEOUT_MS } from '../constants.ts'

export type Equipment = {
  hat: string | null
  glasses: string | null
  top: string | null
  weapon: string | null
}

export type Presence = {
  id: number
  nickname: string | null
  avatar_colors: string[] | null
  expression: string
  equipment: Equipment
  studying: boolean
  study_started_at: number | null
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type StolenBalance = {
  balance_ms: number
  debt_ms: number
  steal_seq: number
}

export type StealResult = {
  amount_ms: number
  thief: StolenBalance
  victim: StolenBalance
}

export interface ApiClient {
  fetchMe(cookie: string): Promise<{ id: number }>
  fetchPresence(userId: number): Promise<Presence>
  stopStudy(userId: number): Promise<{ stopped: boolean }>
  steal(thiefId: number, victimId: number): Promise<StealResult>
  forfeit(userId: number): Promise<{ balance_ms: number; debt_ms: number }>
}

async function request<T>(url: string, headers: Record<string, string>, method = 'GET', body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? headers : { ...headers, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    })
  } catch (error) {
    throw new ApiError(0, `api 요청 실패: ${(error as Error).message}`)
  }
  if (!response.ok) throw new ApiError(response.status, `api 응답 ${response.status}`)
  return (await response.json()) as T
}

export function createApiClient(baseUrl: string, serviceToken: string): ApiClient {
  const serviceHeaders = {
    authorization: `Bearer ${serviceToken}`,
    accept: 'application/json',
  }
  return {
    fetchMe: async (cookie) => {
      const me = await request<{ id: unknown }>(`${baseUrl}/api/auth/me/`, { cookie, accept: 'application/json' })
      if (typeof me.id !== 'number' || !Number.isInteger(me.id)) throw new ApiError(0, 'api 응답 형식이 올바르지 않습니다')
      return { id: me.id }
    },
    fetchPresence: (userId) =>
      request<Presence>(`${baseUrl}/api/internal/users/${userId}/presence/`, serviceHeaders),
    stopStudy: (userId) =>
      request<{ stopped: boolean }>(`${baseUrl}/api/internal/users/${userId}/study/stop/`, serviceHeaders, 'POST'),
    steal: (thiefId, victimId) =>
      request(`${baseUrl}/api/internal/survival/steal/`, serviceHeaders, 'POST', { thief_id: thiefId, victim_id: victimId }),
    forfeit: (userId) => request(`${baseUrl}/api/internal/users/${userId}/survival/forfeit/`, serviceHeaders, 'POST'),
  }
}
