import type { Point } from '../movement/moveBudget.ts'
import testMap from './map/test.json' with { type: 'json' }

const BODY = { left: -21, right: 19, top: 39, bottom: 51 }
const FEET = { x: -1, y: 45 }
const TOLERANCE = 2
const SAMPLE_PX = 8

type TiledMap = {
  width: number
  height: number
  tilewidth: number
  tileheight: number
  layers: Array<{ name: string; data?: number[] }>
  tilesets: Array<{ firstgid: number; tiles?: Array<{ id: number; properties?: Array<{ name: string; value: unknown }> }> }>
}

export type Arena = {
  isBlocked(position: Point): boolean
  canMove(from: Point, to: Point): boolean
  canSee(from: Point, to: Point): boolean
  randomSpawn(random?: () => number): Point
}

function samples(from: Point, to: Point): Point[] {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / SAMPLE_PX))
  return Array.from({ length: steps }, (_, index) => {
    const ratio = (index + 1) / steps
    return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio }
  })
}

export function createArena(map: TiledMap): Arena {
  const { width, height, tilewidth, tileheight } = map
  const solid = new Set(
    map.tilesets.flatMap((tileset) =>
      (tileset.tiles ?? [])
        .filter((tile) => tile.properties?.some((property) => property.name === 'collides' && property.value === true))
        .map((tile) => tileset.firstgid + tile.id),
    ),
  )
  const walls = map.layers.find((layer) => layer.name === 'walls')?.data ?? []

  const isWall = (column: number, row: number) =>
    column < 0 || row < 0 || column >= width || row >= height || solid.has(walls[row * width + column] ?? 0)

  const isBlocked = ({ x, y }: Point) => {
    const lastColumn = Math.floor((x + BODY.right - TOLERANCE) / tilewidth)
    const lastRow = Math.floor((y + BODY.bottom - TOLERANCE) / tileheight)
    for (let row = Math.floor((y + BODY.top + TOLERANCE) / tileheight); row <= lastRow; row++) {
      for (let column = Math.floor((x + BODY.left + TOLERANCE) / tilewidth); column <= lastColumn; column++) {
        if (isWall(column, row)) return true
      }
    }
    return false
  }

  const isClear = (from: Point, to: Point) => samples(from, to).every((point) => !isBlocked(point))

  const spawns: Point[] = []
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const spawn = { x: (column + 0.5) * tilewidth - FEET.x, y: (row + 0.5) * tileheight - FEET.y }
      if (!isBlocked(spawn)) spawns.push(spawn)
    }
  }

  return {
    isBlocked,
    canMove(from, to) {
      if (isClear(from, to)) return true
      return [{ x: to.x, y: from.y }, { x: from.x, y: to.y }].some(
        (corner) => isClear(from, corner) && isClear(corner, to),
      )
    },
    canSee(from, to) {
      const feet = ({ x, y }: Point) => ({ x: x + FEET.x, y: y + FEET.y })
      return samples(feet(from), feet(to)).every(
        (point) => !isWall(Math.floor(point.x / tilewidth), Math.floor(point.y / tileheight)),
      )
    },
    randomSpawn(random = Math.random) {
      const spawn = spawns[Math.floor(random() * spawns.length)]
      if (!spawn) throw new Error('걸을 수 있는 타일이 없습니다')
      return { ...spawn }
    },
  }
}

export const testArena = createArena(testMap)
