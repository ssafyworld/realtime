import { createArena } from '../src/survival/collision.ts'

export function arenaWith(walls: Array<[column: number, row: number]> = []) {
  const data = new Array<number>(40 * 30).fill(0)
  for (const [column, row] of walls) data[row * 40 + column] = 1
  return createArena({
    width: 40,
    height: 30,
    tilewidth: 48,
    tileheight: 48,
    layers: [{ name: 'walls', data }],
    tilesets: [{ firstgid: 1, tiles: [{ id: 0, properties: [{ name: 'collides', value: true }] }] }],
  })
}
