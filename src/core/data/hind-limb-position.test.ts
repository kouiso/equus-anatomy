import { describe, expect, it } from 'vitest'
import { bbox } from '../geometry'
import { pointInPolygon } from '../hit-test'
import { GEOMETRY } from './index'
import type { Point } from '../types'

/**
 * skeleton_left.jpg には後肢が2本描かれていて、x の大きい方が手前の左後肢。
 * 前肢の部位は全部手前の肢に置いとるので、後肢の骨も手前の肢に揃える。
 * 矩形は原画を拡大して読んだ、手前の肢の各骨の範囲（原画 px）。2本の間の隙間と奥の肢は入らん。
 */
type Box = { x0: number; x1: number; y0: number; y1: number }

const BONES: Readonly<Record<string, Box>> = {
  'bone-femur': { x0: 1215, x1: 1270, y0: 480, y1: 620 },
  'bone-patella': { x0: 1170, x1: 1210, y0: 595, y1: 650 },
  'bone-tibia': { x0: 1215, x1: 1300, y0: 660, y1: 790 },
  'bone-tarsus': { x0: 1295, x1: 1358, y0: 760, y1: 849 },
  'bone-metatarsus': { x0: 1318, x1: 1366, y0: 850, y1: 985 },
}

/** 図形全体の外枠。奥の肢（x < 1165）や隙間へ広がっていたら落ちる */
const OUTLINES: Readonly<Record<string, Box>> = {
  'bone-femur': { x0: 1180, x1: 1285, y0: 445, y1: 648 },
  'bone-patella': { x0: 1166, x1: 1210, y0: 590, y1: 650 },
  'bone-tibia': { x0: 1196, x1: 1340, y0: 630, y1: 830 },
  'bone-tarsus': { x0: 1295, x1: 1362, y0: 756, y1: 852 },
  'bone-metatarsus': { x0: 1308, x1: 1372, y0: 838, y1: 1010 },
}

const partOf = (id: string) => {
  const p = GEOMETRY.left.parts.find((q) => q.id === id)
  if (!p?.labelAt) throw new Error(`left: ${id} が無いか labelAt が無い`)
  return { ...p, labelAt: p.labelAt as Point }
}

describe('後肢の骨は手前の肢の骨の上にある', () => {
  it.each(Object.entries(BONES))('%s: 点が手前の肢のその骨の範囲にあり、図形の中にある', (id, box) => {
    const p = partOf(id)
    const [x, y] = p.labelAt
    expect(x).toBeGreaterThanOrEqual(box.x0)
    expect(x).toBeLessThanOrEqual(box.x1)
    expect(y).toBeGreaterThanOrEqual(box.y0)
    expect(y).toBeLessThanOrEqual(box.y1)
    expect(pointInPolygon(p.labelAt, p.points)).toBe(true)
    expect(p.source).toBe('draft')
  })

  it.each(Object.entries(OUTLINES))('%s: 図形が手前の肢のその骨の外枠に収まる', (id, box) => {
    const b = bbox(partOf(id).points)
    expect(b.x).toBeGreaterThanOrEqual(box.x0)
    expect(b.x + b.w).toBeLessThanOrEqual(box.x1)
    expect(b.y).toBeGreaterThanOrEqual(box.y0)
    expect(b.y + b.h).toBeLessThanOrEqual(box.y1)
  })
})

describe('中手骨の点（左側望）', () => {
  it('管骨の柱（y934 で x596〜610）の上にあり、副管骨との隙間（x612）に落ちん', () => {
    const at = GEOMETRY.left.parts.find((p) => p.id === 'bone-cannon')?.labelAt
    if (!at) throw new Error('bone-cannon の点が無い')
    expect(at[1]).toBe(934)
    expect(at[0]).toBeGreaterThanOrEqual(596)
    expect(at[0]).toBeLessThanOrEqual(610)
  })
})
