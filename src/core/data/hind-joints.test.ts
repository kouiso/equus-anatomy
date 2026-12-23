import { describe, expect, it } from 'vitest'
import { bbox } from '../geometry'
import { pointInPolygon } from '../hit-test'
import { GEOMETRY } from './index'
import { STRUCTURE_BY_ID } from './structures'
import type { Point, Polygon } from '../types'

/** 関節の点が入るべき範囲（原画 px）。二者が別々に読んだ中心を含む、手前の肢の関節の囲い */
const JOINTS = {
  'joint-hip': { x0: 1212, x1: 1260, y0: 437, y1: 482 },
  'joint-stifle': { x0: 1172, x1: 1262, y0: 597, y1: 664 },
  'joint-hock': { x0: 1295, x1: 1358, y0: 760, y1: 849 },
  'joint-fetlock-hind': { x0: 1325, x1: 1372, y0: 983, y1: 1013 },
} as const

/** 隣り合う骨と関節。図形どうしが接していること */
const NEIGHBOURS: readonly (readonly [string, string])[] = [
  ['bone-pelvis', 'joint-hip'],
  ['joint-hip', 'bone-femur'],
  ['bone-femur', 'joint-stifle'],
  ['bone-femur', 'bone-patella'],
  ['joint-stifle', 'bone-tibia'],
  ['bone-tibia', 'joint-hock'],
  ['joint-hock', 'bone-tarsus'],
  ['bone-tarsus', 'bone-metatarsus'],
  ['bone-metatarsus', 'joint-fetlock-hind'],
]

const partOf = (id: string) => {
  const p = GEOMETRY.left.parts.find((q) => q.id === id)
  if (!p?.labelAt) throw new Error(`left: ${id} が無いか labelAt が無い`)
  return { ...p, labelAt: p.labelAt as Point }
}

/** 2つの線分が交わる（端が触れるだけなら偽） */
function crosses(a: Point, b: Point, c: Point, d: Point): boolean {
  const side = (p: Point, q: Point, r: Point) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]))
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0
}

function touches(a: Polygon, b: Polygon): boolean {
  if (a.some((p) => pointInPolygon(p, b)) || b.some((p) => pointInPolygon(p, a))) return true
  return a.some((p, i) => b.some((q, j) => crosses(p, a[(i + 1) % a.length]!, q, b[(j + 1) % b.length]!)))
}

describe('後肢の関節（下書き）', () => {
  it.each(Object.entries(JOINTS))('%s: 骨格の層・後肢の下書きとして左にあり、点が手前の肢の関節の上にある', (id, box) => {
    const s = STRUCTURE_BY_ID.get(id)
    expect(s, `${id} が structures.ts に無い`).toBeDefined()
    expect(s!.layer).toBe('skeleton')
    expect(s!.region).toBe('後肢')
    expect(s!.views).toEqual(['left', 'right'])
    const p = partOf(id)
    expect(p.source).toBe('draft')
    expect(pointInPolygon(p.labelAt, p.points)).toBe(true)
    const [x, y] = p.labelAt
    expect(x).toBeGreaterThanOrEqual(box.x0)
    expect(x).toBeLessThanOrEqual(box.x1)
    expect(y).toBeGreaterThanOrEqual(box.y0)
    expect(y).toBeLessThanOrEqual(box.y1)
    // 図形も奥の肢へ広がらん
    expect(bbox(p.points).x).toBeGreaterThanOrEqual(1200)
  })

  it.each(NEIGHBOURS)('%s と %s の図形が接する', (a, b) => {
    expect(touches(partOf(a).points, partOf(b).points)).toBe(true)
  })
})
