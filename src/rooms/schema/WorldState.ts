import { ArraySchema, schema, t, type SchemaType } from '@colyseus/schema'

export const PlayerState = schema(
  {
    nickname: t.string(),
    colors: t.array('string'),
    x: t.number(),
    y: t.number(),
    vx: t.number(),
    vy: t.number(),
    facing: t.string(),
    moving: t.boolean(),
    studying: t.boolean(),
    studyStartedAt: t.number(),
    expression: t.string(),
    hat: t.string(),
    glasses: t.string(),
    top: t.string(),
  },
  'PlayerState',
)
export type PlayerState = SchemaType<typeof PlayerState>

export const WorldState = schema(
  {
    players: t.map(PlayerState),
    timePhase: t.string(),
    timePhaseStartedAt: t.number(),
    timePhaseEndsAt: t.number(),
    survivalStartsAt: t.number(),
    survivalJoined: t.number(),
  },
  'WorldState',
)
export type WorldState = SchemaType<typeof WorldState>

export function colorsOf(colors: readonly string[] | null): ArraySchema<string> {
  return new ArraySchema<string>(...(colors ?? []))
}
