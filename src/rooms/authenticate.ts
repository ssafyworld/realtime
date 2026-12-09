import { ServerError, type AuthContext } from '@colyseus/core'

import { ApiError, type ApiClient, type Presence } from '../api/apiClient.ts'
import {
  REJECT_API_UNAVAILABLE,
  REJECT_NO_PROFILE,
  REJECT_ORIGIN,
  REJECT_UNAUTHENTICATED,
} from '../constants.ts'
import { isAllowedOrigin } from '../origin.ts'

export const FORBIDDEN = 403

export function toUnavailableError(error: unknown): ServerError {
  console.error('api 호출 실패', error)
  return new ServerError(503, REJECT_API_UNAVAILABLE)
}

export async function identify(
  api: ApiClient,
  allowedOrigins: readonly string[],
  context: AuthContext,
): Promise<number> {
  if (!isAllowedOrigin(context.headers.get('origin'), allowedOrigins)) {
    throw new ServerError(FORBIDDEN, REJECT_ORIGIN)
  }
  const cookie = context.headers.get('cookie')
  if (!cookie) throw new ServerError(FORBIDDEN, REJECT_UNAUTHENTICATED)

  try {
    return (await api.fetchMe(cookie)).id
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
      throw new ServerError(FORBIDDEN, REJECT_UNAUTHENTICATED)
    }
    throw toUnavailableError(error)
  }
}

export async function loadProfile(api: ApiClient, userId: number): Promise<Presence & { nickname: string }> {
  let presence: Presence
  try {
    presence = await api.fetchPresence(userId)
  } catch (error) {
    throw toUnavailableError(error)
  }
  if (!presence.nickname) throw new ServerError(FORBIDDEN, REJECT_NO_PROFILE)
  return { ...presence, nickname: presence.nickname }
}
