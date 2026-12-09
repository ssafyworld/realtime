export const ROOM_NAME = 'world'

export const MAP_WIDTH = 1920
export const MAP_HEIGHT = 1440

export const PATCH_RATE_MS = 50
export const MAX_CLIENTS = 500
export const MAX_MESSAGES_PER_SECOND = 60
export const RECONNECT_SECONDS = 15

export const MOVE_REFILL_PER_SECOND = 260
export const MOVE_BUDGET_CAP = 390
export const VELOCITY_MAX_GAP_MS = 300
export const VELOCITY_SMOOTHING = 0.5

export const CHAT_MAX_LENGTH = 200
export const CHAT_LIMIT_COUNT = 5
export const CHAT_LIMIT_WINDOW_MS = 5000
export const CHAT_HISTORY_KEY = 'world:chat-history'
export const CHAT_HISTORY_MAX = 50
export const CHAT_SAVE_TIMEOUT_MS = 3000
export const BADWORD_TIMEOUT_MS = 500
export const BADWORD_THRESHOLD_DEFAULT = 0.95

const MINUTE_MS = 60_000
export const GAME_TIME_PHASES = [
  { name: 'sunrise', ms: 5 * MINUTE_MS },
  { name: 'day', ms: 50 * MINUTE_MS },
  { name: 'sunset', ms: 5 * MINUTE_MS },
  { name: 'night', ms: 30 * MINUTE_MS },
] as const
export type GameTimePhase = (typeof GAME_TIME_PHASES)[number]['name']
export const GAME_TIME_CYCLE_MS = GAME_TIME_PHASES.reduce((sum, phase) => sum + phase.ms, 0)

export const PRESENCE_REFRESH_MIN_INTERVAL_MS = 500
export const API_TIMEOUT_MS = 3000

export const MSG_MOVE = 'move'
export const MSG_CORRECTION = 'correction'
export const MSG_CHAT = 'chat'
export const MSG_CHAT_REJECTED = 'chat-rejected'
export const MSG_CHAT_HISTORY = 'chat-history'
export const MSG_PRESENCE_REFRESH = 'presence-refresh'
export const MSG_SERVER_TIME = 'server-time'
export const MSG_STUDY_SYNC = 'study-sync'

export const EXPRESSIONS = ['default', 'frown', 'x', 'cry', 'smile', 'angry', 'blank'] as const
export type Expression = (typeof EXPRESSIONS)[number]

export const REJECT_UNAUTHENTICATED = 'unauthenticated'
export const REJECT_ORIGIN = 'origin-not-allowed'
export const REJECT_NO_PROFILE = 'profile-required'
export const REJECT_DUPLICATE = 'already-connected'
export const REJECT_API_UNAVAILABLE = 'api-unavailable'
export const USER_LOCK_TTL_SECONDS = 60
export const USER_LOCK_RENEW_MS = 20000
export const CHANNEL_LOCK_TTL_SECONDS = 60
export const CHANNEL_LOCK_RENEW_MS = 20000
export const CHANNEL_MAX = 1000

export const SURVIVAL_ROOM_NAME = 'survival'
export const SURVIVAL_HEARTS = 5
export const SURVIVAL_REVIVE_HEARTS = 3
export const SURVIVAL_STUN_MS = 30_000
export const SURVIVAL_ATTACK_COOLDOWN_MS = 500
export const SURVIVAL_STEAL_MS = 5000
export const SURVIVAL_JOIN_WINDOW_MS = 20_000
export const SURVIVAL_MIN_PLAYERS = 20
export const SURVIVAL_MAX_PLAYERS = 1000
export const ATTACK_RANGE_X = 80
export const ATTACK_RANGE_Y = 40
export const KNOCKBACK_PX = 32
export const SURVIVAL_INTERVAL_MS = 60 * 60_000
export const SURVIVAL_MATCH_MS = 30 * 60_000
export const MATCH_RECORD_TTL_SECONDS = 2 * 60 * 60
export const SURVIVAL_MARK_TTL_SECONDS = 60

export const MSG_SURVIVAL_INVITE = 'survival-invite'
export const MSG_SURVIVAL_ACCEPT = 'survival-accept'
export const MSG_SURVIVAL_ACCEPTED = 'survival-accepted'
export const MSG_SURVIVAL_DECLINE = 'survival-decline'
export const SURVIVAL_JOINED_CHANNEL = 'survival-joined'
export const MSG_SURVIVAL_REJECTED = 'survival-rejected'
export const MSG_SURVIVAL_GO = 'survival-go'
export const MSG_SURVIVAL_CANCELLED = 'survival-cancelled'
export const MSG_SURVIVAL_ENDED = 'survival-ended'
export const MSG_ATTACK = 'attack'
export const MSG_HIT = 'hit'
export const MSG_STEAL = 'steal'
export const MSG_STEAL_SUCCESS = 'steal-success'
export const MSG_STEAL_FAILED = 'steal-failed'
export const MSG_ROBBED = 'robbed'

export const REJECT_NOT_INVITED = 'survival-not-invited'
export const REJECT_LEFT = 'survival-left'
export const REJECT_SURVIVAL_CLOSED = 'survival-closed'
