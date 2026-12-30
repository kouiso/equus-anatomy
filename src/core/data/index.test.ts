import { describe, expect, it } from 'vitest'
import { GEOMETRY } from './index'
import { STRUCTURES } from './structures'

describe('座標データ', () => {
  it('6つの向きが揃っとる', () => {
    expect(Object.keys(GEOMETRY).sort()).toEqual(['female', 'front', 'left', 'male', 'rear', 'right'])
  })

  it('画像の寸法は refresh:meta が実測した値と一致する', () => {
    expect(GEOMETRY.left.size).toEqual({ w: 1600, h: 1200 })
    expect(GEOMETRY.right.size).toEqual({ w: 1600, h: 1200 })
    // 正面・後面は元 1728x1152 の左右に余白が広く、馬が幅の 22〜26% しか
    // 占めてへんかった。scripts/crop-images.ts で切り抜いた後の寸法。
    expect(GEOMETRY.front.size).toEqual({ w: 520, h: 1136 })
    expect(GEOMETRY.rear.size).toEqual({ w: 560, h: 1144 })
    // 雌雄の板は Sisson の図を暗色の地に並べた物 (#215)
    expect(GEOMETRY.female.size).toEqual({ w: 1358, h: 1046 })
    expect(GEOMETRY.male.size).toEqual({ w: 1360, h: 1880 })
  })

  it('どの向きでも馬体が画像幅の 6 割以上を占める（スマホで小さく写らんように）', () => {
    for (const view of ['left', 'front', 'rear', 'female', 'male'] as const) {
      const g = GEOMETRY[view]
      const xs = g.frame.map((p) => p[0])
      const ratio = (Math.max(...xs) - Math.min(...xs)) / g.size.w
      expect(ratio, view).toBeGreaterThan(0.6)
    }
  })

  it('右側望は左側望の鏡像（部位数が一致し、x が反転しとる）', () => {
    expect(GEOMETRY.right.parts.length).toBe(GEOMETRY.left.parts.length)
    const w = GEOMETRY.left.size.w
    for (let i = 0; i < GEOMETRY.left.parts.length; i++) {
      const l = GEOMETRY.left.parts[i]!
      const r = GEOMETRY.right.parts[i]!
      expect(r.id).toBe(l.id)
      expect(r.points[0]![0]).toBeCloseTo(w - l.points[0]![0], 9)
      expect(r.points[0]![1]).toBeCloseTo(l.points[0]![1], 9)
    }
  })

  it('深層筋の絵は存在せん（元アプリにも無い）。無い物を持たせん', () => {
    expect(GEOMETRY.left.images['muscle-deep']).toBeUndefined()
    expect(GEOMETRY.left.images['muscle-superficial']).toBeDefined()
  })
})

describe('解説文', () => {
  it('112件、層の内訳（骨格はプレートに描かれとる骨を追加投入済み）', () => {
    expect(STRUCTURES.length).toBe(112)
    const count = (l: string) => STRUCTURES.filter((s) => s.layer === l).length
    expect([count('skin'), count('muscle'), count('skeleton'), count('organs')]).toEqual([30, 21, 34, 27])
  })

  it('座標を持たん（座標は regions/ が正本）', () => {
    for (const s of STRUCTURES) {
      expect(s).not.toHaveProperty('x')
      expect(s).not.toHaveProperty('y')
    }
  })

  it('id が一意で、必須の解説が全部埋まっとる', () => {
    expect(new Set(STRUCTURES.map((s) => s.id)).size).toBe(112)
    for (const s of STRUCTURES) {
      expect(s.nameJa.length).toBeGreaterThan(0)
      expect(s.summary.length).toBeGreaterThan(0)
      if (s.detail !== 'brief') expect(s.body.length, s.id).toBeGreaterThan(0)
      expect(s.views.length).toBeGreaterThan(0)
    }
  })

  it('名称+1行だけの収録は #215 の生殖器と尿道の16件', () => {
    expect(STRUCTURES.filter((s) => s.detail === 'brief').length).toBe(16)
  })

  it('生殖器と尿道を雌雄の向きで区別する (#215)', () => {
    const views = (id: string) => STRUCTURES.find((s) => s.id === id)?.views
    for (const id of ['organ-ovary','organ-uterine-tube','organ-uterine-horn','organ-uterine-body','organ-cervix','organ-vagina','organ-vulva','organ-mammary-gland']) expect(views(id), id).toEqual(['female'])
    for (const id of ['organ-testis','organ-epididymis','organ-ductus-deferens','organ-ampulla','organ-prostate','organ-bulbourethral-gland','organ-penis']) expect(views(id), id).toEqual(['male'])
    expect(views('organ-urethra')).toEqual(['female', 'male'])
  })

  it('区分は図の出典 (Sisson 1914) の位置に合わせる (#215)', () => {
    const region = (id: string) => STRUCTURES.find((s) => s.id === id)?.region
    // 卵巣は腰椎の下で腹腔の壁に接し (p.597)、子宮角は全部が腹腔の中 (p.600)。卵管はその間
    for (const id of ['organ-ovary', 'organ-uterine-tube', 'organ-uterine-horn']) expect(region(id), id).toBe('腹腔')
    // 子宮体は腹腔と骨盤腔にまたがる (p.601)
    expect(region('organ-uterine-body')).toBe('骨盤腔')
    expect(region('organ-vulva')).toBe('外部生殖器')
  })

  it('深さを持つのは筋肉だけ', () => {
    for (const s of STRUCTURES) {
      if (s.depth !== undefined) expect(s.layer).toBe('muscle')
    }
  })
})
