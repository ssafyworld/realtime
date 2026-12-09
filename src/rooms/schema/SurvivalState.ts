import { schema, t, type SchemaType } from '@colyseus/schema'

export const FighterState = schema(
  {
    nickname: t.string(),
    colors: t.array('string'),
    x: t.number(),
    y: t.number(),
    vx: t.number(),
    vy: t.number(),
    facing: t.string(),
    moving: t.boolean(),
    expression: t.string(),
    hat: t.string(),
    glasses: t.string(),
    top: t.string(),
    weapon: t.string(),
    hearts: t.number(),
    stunnedUntil: t.number(),
    stealTarget: t.string(),
    stealEndsAt: t.number(),
    attackSeq: t.number(),
  },
  'FighterState',
)
export type FighterState = SchemaType<typeof FighterState>

export const SurvivalState = schema(
  {
    players: t.map(FighterState),
    phase: t.string(),
    fightStartsAt: t.number(),
    matchEndsAt: t.number(),
    timePhase: t.string(),
    timePhaseStartedAt: t.number(),
    timePhaseEndsAt: t.number(),
  },
  'SurvivalState',
)
export type SurvivalState = SchemaType<typeof SurvivalState>
