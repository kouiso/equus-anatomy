import type { Layer, Structure } from '../types'

/**
 * 部位の読み仮名。nameJa は漢字が難しい（鬐甲・繋・膁 など）ので、
 * 読みでも引けるようにするための対応表。
 * structures.ts は生成物なので、読みはここに別持ちする。
 */
export const KANA: Readonly<Record<string, string>> = {
  'skin-head': 'とうぶ',
  'skin-ear': 'じかい',
  'skin-neck': 'くび',
  'skin-withers': 'きこう',
  'skin-back': 'せ',
  'skin-croup': 'しり',
  'skin-tail': 'お',
  'skin-chest': 'きょうぜん',
  'skin-cannon': 'かん',
  'skin-hoof': 'ひづめ',
  'skin-hock': 'ひせつ',
  'muscle-masseter': 'こうきん',
  'muscle-brachiocephalicus': 'じょうわんとうきん',
  'muscle-trapezius': 'そうぼうきん',
  'muscle-triceps': 'じょうわんさんとうきん',
  'muscle-latissimus': 'こうはいきん',
  'muscle-oblique': 'がいふくしゃきん',
  'muscle-gluteus': 'ちゅうでんきん',
  'muscle-biceps-femoris': 'だいたいにとうきん',
  'muscle-gastrocnemius': 'ひふくきん',
  'muscle-ecr': 'とうそくしゅこんしんきん',
  'muscle-supraspinatus': 'きょくじょうきん',
  'muscle-infraspinatus': 'きょくかきん',
  'muscle-iliopsoas': 'ちょうようきん',
  'muscle-subclavius': 'さこつかきん',
  'muscle-pectoral': 'きょうきん',
  'muscle-splenius': 'ばんじょうきん',
  'muscle-deltoid': 'さんかくきん',
  'bone-skull': 'とうがい',
  'bone-cervical': 'けいつい',
  'bone-scapula': 'けんこうこつ',
  'bone-humerus': 'じょうわんこつ',
  'bone-ribs': 'ろっこつ',
  'bone-lumbar': 'ようつい',
  'bone-pelvis': 'こつばん',
  'bone-femur': 'だいたいこつ',
  'bone-tibia': 'けいこつ',
  'bone-cannon': 'ちゅうしゅこつ',
  'bone-mandible': 'かがくこつ',
  'bone-radius': 'とうこつ',
  'bone-sacrum': 'せんこつ',
  'bone-sternum': 'きょうこつ',
  'organ-heart': 'しんぞう',
  'organ-lung': 'はい',
  'organ-stomach': 'い',
  'organ-liver': 'かんぞう',
  'organ-spleen': 'ひぞう',
  'organ-intestine': 'しょうちょう',
  'organ-colon': 'だいけっちょう',
  'organ-cecum': 'もうちょう',
  'organ-kidney': 'じんぞう',
  'organ-bladder': 'ぼうこう',
  'bone-thoracic': 'きょうつい',
  'bone-carpus': 'しゅこんこつ',
  'bone-metatarsus': 'ちゅうそくこつ',
  'bone-phalanx': 'しせつこつ',
  'bone-sesamoid': 'きんいしゅしこつ',
  'bone-patella': 'しつがいこつ',
  'bone-tarsus': 'そっこんこつ',
  'bone-caudal': 'びつい',
  'bone-teeth': 'は',
  'skin-muzzle': 'びたん',
  'skin-eye': 'め',
  'skin-forehead': 'ひたい',
  'skin-poll': 'うなじ',
  'skin-throatlatch': 'こうとうぶ',
  'skin-jugular': 'けいこう',
  'skin-shoulder': 'かた',
  'skin-elbow': 'ひじ',
  'skin-forearm': 'ぜんわん',
  'skin-knee': 'わんせつ',
  'skin-fetlock': 'きゅうせつ',
  'skin-pastern': 'つなぎ',
  'skin-coronet': 'ていかん',
  'skin-loin': 'こし',
  'skin-flank': 'ひばら',
  'skin-abdomen': 'はら',
  'skin-thigh': 'だいたい',
  'skin-stifle': 'しつがい',
  'skin-gaskin': 'かたい',
  'muscle-semitendinosus': 'はんけんようきん',
  'muscle-tfl': 'だいたいきんまくちょうきん',
  'muscle-sternocephalicus': 'きょうこつかがくきん',
  'muscle-flexor': 'しくっきんぐん',
  'bone-ulna': 'しゃくこつ',
  'bone-splint': 'ぼたんこつ',
  'bone-atlas-axis': 'かんつい・じくつい',
  'joint-shoulder': 'かたかんせつ',
  'joint-elbow': 'ひじかんせつ',
  'joint-fetlock-fore': 'きゅうせつ',
  'joint-carpus': 'しゅこんかんせつ',
  'organ-ureter': 'にょうかん',
  'joint-hip': 'こかんせつ',
  'joint-stifle': 'しつかんせつ',
  'joint-hock': 'そっこんかんせつ',
  'joint-fetlock-hind': 'きゅうせつ',
  'organ-ovary': 'らんそう',
  'organ-uterine-tube': 'らんかん',
  'organ-uterine-horn': 'しきゅうかく',
  'organ-uterine-body': 'しきゅうたい',
  'organ-cervix': 'しきゅうけい',
  'organ-vagina': 'ちつ',
  'organ-vulva': 'がいいんぶ',
  'organ-mammary-gland': 'にゅうせん',
  'organ-testis': 'せいそう',
  'organ-epididymis': 'ふくせいそう',
  'organ-ductus-deferens': 'ゆせいかん',
  'organ-ampulla': 'せいかんぼうだいぶ',
  'organ-prostate': 'ぜんりつせん',
  'organ-bulbourethral-gland': 'にょうどうきゅうせん',
  'organ-penis': 'いんけい',
  'organ-urethra': 'にょうどう',
}

export function kanaOf(id: string): string | undefined {
  return KANA[id]
}

/**
 * 総称・通称の読み。部位固有の読みではないが、
 * 「hone」「ashi」みたいな大まかな呼び方でも引けるようにするための別名（#71）。
 *
 * id ごとの手書き対応表は元データ（region/layer）とずれるので、
 * 別名は region と layer から機械的に導出する。ずれたらテストが落ちる。
 */
const REGION_ALIAS: Readonly<Record<string, string>> = {
  頭部: 'あたま',
  頸部: 'くび',
  前肢: 'あし',
  後肢: 'あし',
}

/** 骨は region をまたいで散るので、部位ではなく層へ張る */
const LAYER_ALIAS: Readonly<Partial<Record<Layer, string>>> = {
  skeleton: 'ほね',
}

export function kanaAliasOf(s: Structure): readonly string[] {
  return [REGION_ALIAS[s.region], LAYER_ALIAS[s.layer], ...(NAME_KANA_ALIASES[s.id] ?? [])].filter(
    (a): a is string => a !== undefined,
  )
}

// #220: 変更前の読みと、原典で支持されたウマの同義名の読みを検索で保持する。
const NAME_KANA_ALIASES: Readonly<Record<string, readonly string[]>> = {
  'bone-metatarsus': ['ちゅうしこつ'],
  'bone-tarsus': ['ふこつ'],
  'muscle-sternocephalicus': ['きょうこつとうきん'],
  // 表示名に合わせて読みを「かんつい・じくつい」に直した。まとめた呼び方（環軸椎）でも引けるよう残す
  'bone-atlas-axis': ['かんじくつい'],
  // 肘関節の音読み。「ひじ」だけでなく「ちゅう」でも引けるようにする
  'joint-elbow': ['ちゅうかんせつ'],
  // 馬の世界での呼び名「前膝」「腕節」でも引けるようにする。検索は部分一致なので「ひざ」でもこれに当たる（馬の世界で「膝」は前肢の手根を指すので、それでよい）
  'joint-carpus': ['まえひざ', 'わんせつ'],
  // 尿管の別名「輸尿管」の読み
  'organ-ureter': ['ゆにょうかん'],
  // 足根関節の通称「飛節」の読み
  'joint-hock': ['ひせつ'],
  // 膝関節の訓読みと、馬の世界での呼び名「後膝」の読み。「ひざ」では手根関節（前膝）と膝関節の両方が出る
  'joint-stifle': ['ひざかんせつ', 'あとひざ'],
}
