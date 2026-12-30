import { usePersistenceRetryOnFocus } from '../../ui/persistence-banner'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { areaHasParts } from '../../core/area-availability'
import { visibleStructures } from '../../core/visible-parts'
import { bottomOverlayMaxWidth, canvasOverlayRects, conditionsBeside, rightBelowTop, selectorMaxWidth, TOP_ACTION_GAP } from '../../core/canvas-overlay'
import { GEOMETRY, STRUCTURE_BY_ID } from '../../core/data'
import { areaLabel, structureName, structureText } from '../../core/i18n'
import { oppositeLateralView } from '../../core/map-entry'
import { hasLayerPlate, hasPlate, layerHasDepth, normalizeDepth } from '../../core/plate-availability'
import { plateIdOf, type Depth, type Layer, type Part, type View as ViewId } from '../../core/types'
import { fit, zoomByStep } from '../../core/zoom'
import { AnatomyCanvas } from '../../ui/anatomy-canvas'
import { ariaLevel } from '../../ui/aria'
import { changeConditions, DEPTHS, LAYERS, VIEWS, useAnatomy, emptyTapBack, deselectAnatomyPart, focusAnatomyPart, resetAnatomy, pickAnatomyArea, pickAnatomyPartByTap, selectAnatomyCandidate, setAnatomyViewBox, showOppositeAnatomySide, stepBackAnatomy } from '../../ui/anatomy-state'
import { ChipRow } from '../../ui/chip-row'
import { nextBackStep } from '../../core/back-step'
import { useAnatomyBackHandler } from '../../ui/anatomy-back-handler'
import { BackIcon, CloseIcon, MinusIcon, PlusIcon, ResetIcon, SwapSidesIcon } from '../../ui/icons'
import { SHORT_ROOT_HEIGHT, panelLayout, type PanelRoom } from '../../core/panel-height'
import { useLocale, useT } from '../../ui/locale-store'
import { breakpointLg, color, fontSans, radius } from '../../ui/theme'

let lastLayout = { width: 0, height: 0 }
// 縦長で部位を選んだ時の操作の1段（デザイン review-2026-11-anatomy 列3）の寸法。左右の余白・ボタンの間隔・反対側のボタンの幅
const ROW_PAD = 16
const ROW_GAP = 6
const SIDE_WIDTH = 48

export default function AnatomyScreen() {
 usePersistenceRetryOnFocus()
  useAnatomyBackHandler()
  const {view,layer,depth,selectedPartId,candidatePartIds,areaId,zoom} = useAnatomy()
  const params = useLocalSearchParams<{part?:string}>()
  const locale = useLocale()
  const t = useT()
  const router = useRouter()
  const opening = useRef(false)
  useFocusEffect(useCallback(()=>{opening.current=false},[]))
  const [size,setSize]=useState(lastLayout)
  const wide=size.width>=breakpointLg && size.width>size.height
  useEffect(()=>{if(typeof params.part==='string'){focusAnatomyPart(params.part);router.setParams({part:undefined})}},[params.part,router])
  const geometry=GEOMETRY[view]
  const viewBox=zoom??fit(geometry.size)
  const setViewBox=setAnatomyViewBox
  const reset=resetAnatomy
  const pickArea=pickAnatomyArea
  const open=(kind:'conditions'|'parts'|'detail')=>{
    if(opening.current)return
    opening.current=true
    router.push({pathname:'/overlay',params:{kind,view,layer,depth,area:areaId??'',id:selectedPartId??'',source:'anatomy'}})
  }
  const plate = plateIdOf(layer, depth)
  const image = geometry.images[plate]
  const mode: 'area' | 'part' = areaId === null && geometry.areas.length > 0 ? 'area' : 'part'
  // 出す部位の条件（向き・場所・層・深さ）は core の visibleStructures に1つだけ置く。
  // 図形・一覧・計数・場所を選んだ時の寄せ先が同じ集合を見るため (#277)
  const visiblePartIds = new Set(visibleStructures(STRUCTURE_BY_ID.values(), { view, areaId }).map((s) => s.id))
  // 今の向き・層に部位が無い場所は、選んでも何も出ん行き止まり。押せない状態で出す
  const effectiveDepth: Depth = normalizeDepth(geometry, layer, depth)
  const disabledAreaIds = new Set(geometry.areas.filter((a) => !areaHasParts(STRUCTURE_BY_ID.values(), a.id, { view, layer, depth: effectiveDepth })).map((a) => a.id))
  const selected = selectedPartId ? (STRUCTURE_BY_ID.get(selectedPartId) ?? null) : null
  const oppositeView = selected ? oppositeLateralView(selected, view) : null

  const inArea = (id: string) => visiblePartIds.has(id)
  const placed = geometry.parts.filter((p) => p.layer === layer && (p.depth ?? depth) === depth && inArea(p.id)).length
  const expected = visibleStructures(STRUCTURE_BY_ID.values(), { view, areaId, layer, depth }).length

  const notes = [
    view === 'right' ? t('anatomy.mirroredNote') : null,
    image === undefined ? t('anatomy.noPlate') : null,
  ].filter((n): n is string => n !== null)
  const notesSeparator = locale === 'en' ? ' ' : ''
  // 解除の手段は「× ボタン」の他に見えるものが無い。空白タップ(と Android の端末 BACK)を
  // 初見で知る術が無いので、選択中は一文で添える
  const deselectHint = Platform.OS === 'android' ? t('anatomy.deselectHintAndroid') : t('anatomy.deselectHint')
  // 高さ未確定の初回描画は従来経路にする。ScrollView 経路だと図が最終寸法でしか描かれず、
  // 寸法が縮む遷移が消えて、遷移直後のタップを新寸法で判定する経路が試せなくなる
  const shortRoot = !wide && size.height > 0 && size.height < SHORT_ROOT_HEIGHT
  // 縦長で部位を選んだ時は、戻る・反対側・解除を1段に並べる（デザイン review-2026-11-anatomy 列3）。
  // 2段だと 390×844 で状態の1行が操作の列に隠れる。横長（右の欄）は今まで通り、反対側がある時だけ2段にする
  const rowActions = selected !== null && !wide
  // 文字のある2つ（戻る・解除）は同じ幅にする（デザイン。間の反対側のボタンが真ん中に来る）。
  // その幅は画面の幅から出して下限として渡す。ボタンを測って決めると、測る→置き直す→測り直すの往復になりうる。
  // 文字が下限より長い時（320px・文字200%・英語）は中身の幅が勝ち、入りきらん分は次の段へ折り返す。
  // 0.5 引くのは、3つの合計が丁度の幅になって端数の丸めで折り返すのを防ぐため
  const rowTextWidth = (size.width - 2 * ROW_PAD - (oppositeView ? SIDE_WIDTH + 2 * ROW_GAP : ROW_GAP)) / 2 - 0.5
  const rowTextStyle = [styles.rowAction, { minWidth: Math.max(0, rowTextWidth) }]
  const backStyle = rowActions ? rowTextStyle : !selected ? null : oppositeView ? styles.backWithSide : styles.panelActionCompact
  const deselectStyle = rowActions ? rowTextStyle : oppositeView ? styles.panelActionFull : styles.panelActionCompact
  const [canvasHeight, setCanvasHeight] = useState(0)
  // 本文をスクロールしても、選択を解除する操作は同じ位置に残す。
  const deselectBtn = selected ? (
    <Pressable accessibilityRole="button" testID="close-sheet" accessibilityLabel={t('anatomy.deselect')} onPress={deselectAnatomyPart} style={[styles.reselect,styles.deselect,deselectStyle]}>
      <CloseIcon color={color.fg} size={14} /><Text style={styles.deselectText}>{t('anatomy.deselect')}</Text>
    </Pressable>
  ) : null
  // 「1つ戻る」チップ。出す段の判定は nextBackStep が唯一の情報源で、
  // 読み上げにはどの段へ戻るかを添える(端末 BACK・空白タップと同じ梯子)
  const backStep = nextBackStep({selectedPartId, areaId, zoom})
  // ズーム列と12px離す。文字拡大時の省略表示でも読み上げには全文を残す。
  const canvasWidth = size.width - (wide ? 320 : 0)
  const selectorMaxW = selectorMaxWidth(canvasWidth)
  const selectorLabel = mode === 'area' ? t('anatomy.areasAndParts') : t('anatomy.partsList')
  // 表示条件は上段の部位一覧の右に置く（#323。左下だと探しにくいという声）。並ばん幅では右端の下の段へ送る。
  // 置き場は2つのボタンの測った幅だけで決める（往復しない理由は conditionsBeside）
  const [selectorWidth, setSelectorWidth] = useState(0)
  const [topLeftHeight, setTopLeftHeight] = useState(0)
  const [conditionsBox, setConditionsBox] = useState({ width: 0, height: 0 })
  const beside = conditionsBeside({ canvasWidth, selectorWidth, conditionsWidth: conditionsBox.width })
  // 置き場が決まるまでは見せない。初回に部位一覧の横へ仮に置いた表示条件がズームに被って見えるのを防ぐ
  const conditionsMeasured = selectorWidth > 0 && conditionsBox.width > 0
  // 詳しく読むは図の左下に重ねる(Issue #178)。上段と縦に重なる低い図では、従来どおり下のボタン列へ戻す。
  // 上段の高さは部位一覧の列（2行になりうる）と、下の段へ送った表示条件の下端の高い方
  const overlayHeight = 48
  const rightHeight = beside ? 48 : rightBelowTop(topLeftHeight) - 12 + conditionsBox.height
  const topUsed = 12 + Math.max(48, topLeftHeight, rightHeight)
  const overlayFits = !selected || canvasHeight === 0 || canvasHeight >= topUsed + 12 + overlayHeight + 12
  // 左下は上段のズーム列と並ばんので、上段より広く取れる（文字拡大でも省略せず読ませる）
  const bottomMaxW = bottomOverlayMaxWidth(canvasWidth)
  const [overlayWidth, setOverlayWidth] = useState(0)
  const readMoreBtn = (style: StyleProp<ViewStyle>, textStyle: StyleProp<TextStyle>, testID?: string) => selected ? (
    <Pressable accessibilityRole="button" testID={testID} onPress={()=>open('detail')} style={style}><Text numberOfLines={1} style={textStyle}>{t('anatomy.readMore')}</Text></Pressable>
  ) : null
  // 文字拡大で入りきらん時は省略せず折り返す（#323）
  const conditionsBtn = (style: StyleProp<ViewStyle>) => (
    <Pressable accessibilityRole="button" testID="conditions" onPress={()=>open('conditions')}
      onLayout={e=>{ const {width,height}=e.nativeEvent.layout; if(width>0&&height>0) setConditionsBox(prev=>prev.width===width&&prev.height===height?prev:{width,height}) }}
      style={[styles.canvasAction,styles.topAction,style,conditionsMeasured?null:styles.unplaced]}>
      <Text style={styles.stepBackText}>{t('anatomy.conditions')}</Text>
    </Pressable>
  )
  const backLabel = backStep === 'part' ? t('anatomy.backPartLabel') : backStep === 'area' ? t('anatomy.backAreaLabel') : backStep === 'zoom' ? t('anatomy.backZoomLabel') : ''

  // 層・向き・深さのチップ。押せるかは表示条件の画面と同じ hasLayerPlate / hasPlate で決める。
  // 層と深さを替えても場所と寄りは残り、向きを替えた時だけ外れる（changeConditions の既存の動き）。
  // 層を替えた先で今の深さの図が無ければ、図のある深さへ寄せて空の図に着地させない
  const changeLayer = (next: Layer) => changeConditions(view, next, normalizeDepth(geometry, next, depth))
  const changeView = (next: ViewId) => changeConditions(next, layer, normalizeDepth(GEOMETRY[next], layer, depth))
  const changeDepth = (next: Depth) => changeConditions(view, layer, next)
  // 今の層に絵が無い向き（雌・雄は内臓だけ）は出さない。押せないチップを並べると向きの行が折り返し、200px の欄に3行が収まらん (#215)
  const viewItems = VIEWS.filter((candidate) => hasLayerPlate(GEOMETRY[candidate.id], layer)).map((candidate) => ({ ...candidate, label: t(`view.${candidate.id}`) }))
  // 部位を選んでいる間は、名前・要約・操作を先に見せる。ただし横長の右の欄は常に出す
  const showChips = wide || selected === null
  const conditionChips = showChips ? (
    <View testID="condition-chips" style={styles.conditionChips}>
      <View style={[styles.chipGroupRow, wide ? styles.chipGroupRowStacked : null]}>
        <Text style={styles.chipGroupLabel}>{t('overlay.layer')}</Text>
        <View style={[styles.chipGroupChips, wide ? styles.chipGroupChipsStacked : null]}>
          <ChipRow wrap compact ariaLabel={t('overlay.layer')} value={layer} onChange={changeLayer}
            items={LAYERS.map((candidate) => ({ ...candidate, label: t(`layer.${candidate.id}`), disabled: !hasLayerPlate(geometry, candidate.id) }))} />
        </View>
      </View>
      <View style={[styles.chipGroupRow, wide ? styles.chipGroupRowStacked : null]}>
        <Text style={styles.chipGroupLabel}>{t('overlay.view')}</Text>
        <View style={[styles.chipGroupChips, wide ? styles.chipGroupChipsStacked : null]}>
          <ChipRow wrap compact tight={viewItems.length > 4} ariaLabel={t('overlay.view')} value={view} onChange={changeView} items={viewItems} />
        </View>
      </View>
      {layerHasDepth(layer) ? (
        <View style={[styles.chipGroupRow, wide ? styles.chipGroupRowStacked : null]}>
          <Text style={styles.chipGroupLabel}>{t('overlay.depth')}</Text>
          <View style={[styles.chipGroupChips, wide ? styles.chipGroupChipsStacked : null]}>
            <ChipRow wrap compact ariaLabel={t('overlay.depth')} value={effectiveDepth} onChange={changeDepth}
              items={DEPTHS.map((candidate) => {
                const disabled = !hasPlate(geometry, 'muscle', candidate.id)
                // 図の無い深さは、押せない理由が字面で分かるようにする（デザイン: 深層筋（図なし））
                return { ...candidate, label: disabled && candidate.id === 'deep' ? t('depth.deepNoPlate') : t(`depth.${candidate.id}`), disabled }
              })} />
          </View>
        </View>
      ) : null}
    </View>
  ) : null

  const candidatesNode = candidatePartIds.length > 1 && selectedPartId ? <View testID="part-candidates">
    <Text style={styles.hint}>{t('anatomy.candidates')}</Text>
    <ChipRow wrap ariaLabel={t('anatomy.candidates')} value={selectedPartId} onChange={selectAnatomyCandidate}
      items={candidatePartIds.map((id) => ({ id, label: STRUCTURE_BY_ID.has(id) ? structureName(STRUCTURE_BY_ID.get(id)!, locale) : id }))} />
  </View> : null
  // 今の向き・層・深さの1行。置き場は常に本文で、部位を選んだ時は要約の下（デザイン review-2026-11-anatomy 列3）。
  // 幅を測って置き場を変えることはしない。本文は Web では縦のスクロールバーのぶん狭く、測った幅で動かすと置き場が往復する（#324）
  const statusNode = <Text testID="view-status" style={styles.note}>{t(`view.${view}`)} · {t(`layer.${layer}`)}{layerHasDepth(layer)?` · ${t(`depth.${depth}`)}`:''}</Text>
  const nameNode = (style?: StyleProp<TextStyle>) => selected ? <Text accessibilityRole="header" {...ariaLevel(2)} style={[styles.selectedName,style]}>{structureName(selected, locale)}</Text> : null
  // 場所を選んだ後は、デザイン b159 A-2 の「前肢 — 部位を選んでください」と場所の名前を出す
  const selectedArea = areaId === null ? undefined : geometry.areas.find((a) => a.id === areaId)
  const partHint = selectedArea ? t('anatomy.hintAreaSelected', { area: areaLabel(selectedArea, t) }) : t('anatomy.hintPart')
  const hintNode = selected ? null : <Text style={styles.hint}>{mode==='area'?t('anatomy.hintArea'):partHint}</Text>
  // 図の上の実線（実測）と破線（下書き・未測定）の区別を説明する凡例（b173 列4・#173）。
  // 下書きの部位が1つも出とらん図では、意味の無い行を増やさんために出さん。
  // 絞り方は描画（AnatomyCanvas）の visibleParts + visiblePartIds と同じでないと、
  // 破線が無い図に凡例だけ出る矛盾になる
  const draftOnFigure = mode === 'part' && geometry.parts.some((p) => p.layer === layer && (p.depth ?? depth) === depth && inArea(p.id) && p.source === 'draft')
  // 説明欄の中に置くと固定の高さを1行食って、文字を大きくした端末で本文が読めんくなる
  // （text-scale・panel-followups の契約）。図の左下に浮かせると本文の高さは減らん。
  // 選択中で操作ボタンが図の左下に乗る時は、重なりを避けるため凡例は出さん
  const draftLegendNode = draftOnFigure && !(selected && overlayFits) ? (
    <View testID="draft-legend" pointerEvents="none" style={styles.legendRow}>
      <View style={styles.legendLine} />
      <Text style={styles.legendText}>{t('canvas.legendMeasured')}</Text>
      <View style={[styles.legendLine, styles.legendLineDraft]} />
      <Text style={styles.legendText}>{t('canvas.legendDraft')}</Text>
    </View>
  ) : null
  const detailNodes = <>
    {selected?<Text testID="deselect-hint" style={styles.note}>{deselectHint}</Text>:null}
    {selected && (wide || size.height>=600)?<Text style={styles.hint} numberOfLines={2}>{(structureText(selected, locale).summary !== selected.summary ? t('detail.draftTag') : '') + structureText(selected, locale).summary}</Text>:null}
    {selected&&!geometry.parts.some(p=>p.id===selected.id&&inArea(p.id))?<Text style={styles.note}>{t('anatomy.unplacedSelected')}</Text>:null}
    {statusNode}
    {notes.length?<Text style={styles.note}>{notes.join(notesSeparator)}</Text>:null}
    {expected>placed?<Text style={styles.note} testID="placement-status">{t('anatomy.unplacedCount', { count: expected - placed })}</Text>:null}
  </>

  const anatomyContent = <>
      <View style={[styles.canvasWrap,shortRoot?styles.shortCanvas:null]} onLayout={e=>setCanvasHeight(e.nativeEvent.layout.height)}>
        <AnatomyCanvas
          reservedRects={size.width ? canvasOverlayRects({
            canvasWidth,
            // 戻る操作は説明パネルにあるため、図上の予約枠を残さない。
            showBack: false,
            shortCanvas: false,
            topLeftHeight,
            ...(beside ? {} : {rightBelow: conditionsBox}),
            ...(selected && overlayFits && canvasHeight > 0 ? {bottom: {canvasHeight, height: overlayHeight, width: overlayWidth}} : {}),
          }) : []}
          geometry={geometry}
          image={image}
          layer={layer}
          depth={depth}
          viewBox={viewBox}
          onViewBox={setViewBox}
          mode={mode}
          visiblePartIds={visiblePartIds}
          selectedPartId={selectedPartId}
          mirrored={view === 'right'}
          labelOf={(p: Part) => {
            const s = STRUCTURE_BY_ID.get(p.id)
            return s ? structureName(s, locale) : p.id
          }}
          onPickArea={pickArea}
          disabledAreaIds={disabledAreaIds}
          onPickPart={(p, candidates) => pickAnatomyPartByTap(p.id, candidates.map((part) => part.id))}
          onPickNothing={emptyTapBack}
        />
        {/* 上段は左から ズーム・部位一覧・表示条件。ギャップのタッチは図のパンへ通し、子の操作は個別に受け付ける */}
        <View style={styles.topCluster} pointerEvents="box-none">
          <View style={styles.tools} pointerEvents="box-none">
            <IconButton
              testID="zoom-in"
              label={t('anatomy.zoomIn')}
              onPress={() => setViewBox((vb) => zoomByStep(vb, 1.6, geometry.size, geometry.mask))}
            >
              <PlusIcon color={color.fg} size={16} />
            </IconButton>
            <IconButton
              testID="zoom-out"
              label={t('anatomy.zoomOut')}
              onPress={() => setViewBox((vb) => zoomByStep(vb, 1 / 1.6, geometry.size, geometry.mask))}
            >
              <MinusIcon color={color.fg} size={16} />
            </IconButton>
            <IconButton testID="zoom-reset" label={t('anatomy.zoomReset')} onPress={reset}>
              <ResetIcon color={color.fg} size={16} />
            </IconButton>
          </View>
          {/* 縮めず、上限の幅で折り返す。部位一覧の幅が置き場に依らんことが、表示条件の置き場を往復させん前提 */}
          <View testID="canvas-top-left" style={styles.leftCluster} pointerEvents="box-none" onLayout={e=>{ const h=e.nativeEvent.layout.height; if(h>0) setTopLeftHeight(h) }}>
            <Pressable accessibilityRole="button" testID="part-selector" accessibilityLabel={selectorLabel} onPress={()=>open('parts')}
              onLayout={e=>{ const w=e.nativeEvent.layout.width; if(w>0) setSelectorWidth(w) }}
              style={[styles.canvasAction, styles.topAction, {maxWidth: selectorMaxW}]}>
              <Text style={styles.stepBackText}>{selectorLabel}</Text>
            </Pressable>
            {beside ? conditionsBtn(null) : null}
          </View>
        </View>
        {beside ? null : conditionsBtn([styles.rightBelow, {top: rightBelowTop(topLeftHeight), maxWidth: bottomMaxW}])}
        {selected && overlayFits ? (
          <View testID="canvas-actions" onLayout={e=>setOverlayWidth(e.nativeEvent.layout.width)} style={[styles.bottomCluster,{maxWidth: bottomMaxW}]}>
            {readMoreBtn([styles.canvasAction,styles.canvasPrimary,{maxWidth: bottomMaxW}],[styles.stepBackText,{color:color.accentFg}],'read-more')}
          </View>
        ) : null}
        {draftLegendNode}
      </View>

      <AnatomyPanel snug={!wide && showChips} wide={wide} rootHeight={size.height} heading={wide ? null : nameNode()} actionsInRow={rowActions} actions={backStep || selected || !overlayFits ? <>
          {/* 選択円を覆わず、本文をスクロールしても戻る操作を見失わないようにする。 */}
          {backStep ? <Pressable accessibilityRole="button" testID="step-back" accessibilityLabel={backLabel} onPress={stepBackAnatomy} style={[styles.reselect,styles.stepBack,backStyle]}>
            <BackIcon color={color.fg} size={14} /><Text style={[styles.stepBackText,styles.panelActionText]}>{t('anatomy.back')}</Text>
          </Pressable> : null}
          {oppositeView ? <Pressable testID="opposite-side" accessibilityRole="button" accessibilityLabel={t('anatomy.oppositeSide', { view: t(`view.${oppositeView}`) })} onPress={showOppositeAnatomySide} style={[styles.sideToggle,rowActions ? styles.rowSide : null]}>
            <SwapSidesIcon color={color.fg} size={rowActions ? 18 : 20} />
          </Pressable> : null}
          {deselectBtn}
          {!overlayFits ? <>
            {readMoreBtn([styles.reselect,styles.primary,rowActions ? styles.panelActionFull : styles.panelActionCompact],[styles.reselectText,{color:color.accentFg}])}
          </> : null}
        </> : null}>
          {/* 横長は層・向き・深さを右の欄の一番上に常に置き、名前と要約はその下（境目の線の下）に出す。
              縦長は部位を選んでいる間チップを出さず、名前と操作を先に見せる */}
          {wide ? <>
            {conditionChips}
            <View style={styles.belowChips}>{selected ? <View style={styles.row}>{nameNode({flex:1})}</View> : null}{candidatesNode}{hintNode}{detailNodes}</View>
          </> : <>
            {candidatesNode}{hintNode}{conditionChips}{detailNodes}
          </>}
      </AnatomyPanel>
  </>

  return (
    <View onLayout={e=>{
      const {width,height}=e.nativeEvent.layout
      if(width>0 && height>0) { lastLayout={width,height}; setSize(lastLayout) }
    }} style={[styles.root, wide ? styles.rootWide : null]}>
      {shortRoot?<ScrollView testID="anatomy-flow" style={styles.scroll} contentContainerStyle={styles.flowContent}>{anatomyContent}</ScrollView>:anatomyContent}
    </View>
  )
}

/**
 * 計測した高さはこの部品の中だけで持つ。画面全体の state にすると、文字の再計測や
 * 選択で説明欄が変わるたびに図（AnatomyCanvas）とジェスチャまで作り直すことになる。
 */
function AnatomyPanel(props: { snug?: boolean; wide: boolean; rootHeight: number; actions: React.ReactNode | null; actionsInRow: boolean; heading: React.ReactNode; children: React.ReactNode }) {
  const { wide, rootHeight } = props
  const [room, setRoom] = useState<PanelRoom>({ actions: 0, content: 0, heading: 0, title: 0 })
  // 詳細シートが開く/閉じる間、下の画面は一瞬レイアウト0を報告する。実際に0pxになる
  // 部品は無いので、0は潜った間の化けた値として捨てる(残すと高さが揺れて図まで揺れる)
  const measure = (key: keyof PanelRoom, value: number) => {
    if (value <= 0) return
    setRoom((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }))
  }
  const { height, tiny, crowded, short } = panelLayout({
    wide,
    rootHeight,
    hasHeading: Boolean(props.heading),
    actionsAbsent: props.actions === null,
    room,
  })
  const actions = !props.actions ? null : (
    <View style={crowded ? styles.panelActionsDivided : null}>
      {/* 余白を持たん枠で測る。Web の onLayout は中身の箱の大きさが変わった時しか届かんので、
          余白だけ変わった時（短い画面で下の余白を詰めた時など）に余白を持つ側で測ると古い高さが残る */}
      <View onLayout={(e) => measure('actions', e.nativeEvent.layout.height)}>
        <View style={[styles.panelActions,props.actionsInRow?styles.panelActionsRow:null,short?styles.panelActionsShort:null]}>
          {props.actions}
        </View>
      </View>
    </View>
  )
  const heading = !props.heading ? null : (
    <View style={[styles.panelHeading,short?styles.panelHeadingShort:null]} onLayout={e=>measure('heading',e.nativeEvent.layout.height)}>
      {/* 名前の行だけの高さも測る。文字の倍率を、上の余白に依らず名前の行から推すため（panelLayout） */}
      <View onLayout={e=>measure('title',e.nativeEvent.layout.height)}>{props.heading}</View>
    </View>
  )
  return (
    <View testID="anatomy-panel" style={wide ? styles.panelWide : [styles.panel, { height }]}>
      {tiny ? null : heading}
      <ScrollView testID="anatomy-panel-scroll" nestedScrollEnabled style={styles.scroll} contentContainerStyle={[styles.content,props.snug?styles.contentSnug:null,short?styles.contentShort:null]} onContentSizeChange={(_w, h) => measure('content', h)}>
        {tiny ? heading : null}
        {props.children}
        {tiny ? actions : null}
      </ScrollView>
      {tiny ? null : actions}
    </View>
  )
}

function IconButton(props: { testID: string; label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      style={styles.iconButton}
    >
      {props.children}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, flexDirection: 'column', backgroundColor: color.bg },
  rootWide: { flexDirection: 'row' },
  canvasWrap: { flex: 1, minHeight: 0, position: 'relative' },
  tools: { flexDirection: 'row', gap: 6 },
  topCluster: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  leftCluster: { flexDirection: 'row', alignItems: 'flex-start', gap: TOP_ACTION_GAP },
  // 部位一覧の横に並ばん時の表示条件。上端は rightBelowTop
  rightBelow: { position: 'absolute', right: 12 },
  // 上段の2つ（部位一覧・表示条件）は横の余白を8pxに詰め、390pxで日英とも1行に並べる（#323）。
  // 縮めない（flexShrink 0）。高さは文字が折り返した時だけ48pxより伸びる
  topAction: { flexShrink: 0, height: 'auto', minHeight: 48, paddingHorizontal: 8, paddingVertical: 6 },
  unplaced: { opacity: 0 },
  bottomCluster: { position: 'absolute', bottom: 12, left: 12, flexDirection: 'column', alignItems: 'flex-start', gap: 12 },
  canvasPrimary: { backgroundColor: color.bone },
  canvasAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    minWidth: 48,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    // iconButton と同じ raised/90。図の上に浮くので少し透かして下の絵を見せる
    backgroundColor: 'rgba(30,33,38,0.9)',
    borderWidth: 1,
    borderColor: color.lineStrong,
    boxShadow: '0 8px 30px rgba(0,0,0,0.45)',
  },
  stepBackText: { fontFamily: fontSans, fontSize: 13, lineHeight: 16, color: color.fg, flexShrink: 1 },
  iconButton: {
    width: 48,
    height: 48,
    borderRadius: radius.pill,
    // raised/90。図の上に浮くので少し透かして下の絵を見せる
    backgroundColor: 'rgba(30,33,38,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 8px 30px rgba(0,0,0,0.45)',
  },
  panel: {
    flexShrink: 0,
    overflow: 'hidden',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    backgroundColor: color.surface,
    boxShadow: '0 8px 30px rgba(0,0,0,0.45)',
  },
  panelWide: {
    width: 320,
    alignSelf: 'stretch',
    overflow: 'hidden',
    backgroundColor: color.surface,
    borderLeftWidth: 1,
    borderLeftColor: color.line,
  },
  panelActions: {flexShrink:0,flexDirection:'row',flexWrap:'wrap',gap:ROW_GAP,paddingHorizontal:12,paddingBottom:8},
  // 縦長で部位を選んだ時の1段。左右と下の余白はデザイン（列3）の説明欄の余白（16・12）に合わせる
  panelActionsRow: {paddingHorizontal:ROW_PAD,paddingBottom:12},
  // 文字のあるボタンは中身の幅を基準に残りを分け合う。入りきらん時に次の段へ送るのはレイアウト（flexWrap）に任せ、省略はしない
  rowAction: {flexBasis:'auto',flexGrow:1,flexShrink:1,minHeight:44,alignSelf:'stretch'},
  rowSide: {minHeight:44},
  panelActionCompact: {flexBasis:'45%',flexGrow:1,flexShrink:1,minWidth:0},
  panelActionFull: {flexBasis:'100%',flexGrow:1,flexShrink:1,minWidth:0},
  panelActionText: {lineHeight:20},
  backWithSide: {flexBasis:0,flexGrow:1,flexShrink:1,minWidth:0},
  sideToggle: {width:SIDE_WIDTH,minHeight:48,alignItems:'center',justifyContent:'center',borderRadius:radius.pill,backgroundColor:color.raised,borderWidth:1,borderColor:color.lineStrong},
  stepBack: {minHeight:48,minWidth:48,flexDirection:'row',alignItems:'center',gap:6,borderWidth:1,borderColor:color.lineStrong},
  shortCanvas: {flex:0,flexShrink:0,height:320,minHeight:320},
  flowContent: {flexGrow:1},
  panelActionsShort: {paddingBottom:4},
  // 上の余白はデザイン（review-2026-11-anatomy 列3）の説明欄の余白に合わせる
  panelHeading: {paddingHorizontal:16,paddingTop:12},
  panelHeadingShort: {paddingTop:4},
  contentShort: {paddingVertical:4,gap:4},
  // 縦長で層・向き・深さの3行を出す時は、上下の余白を詰めて200pxの欄に収める（チップの押す高さ44pxは変えん）
  contentSnug: {paddingVertical:4},
  // 説明欄が途中で切れてスクロールになる時、ボタン列と重なって見えんよう境目を引く
  panelActionsDivided: {borderTopWidth:1,borderTopColor:color.line,paddingTop:8},
  primary: {backgroundColor:color.bone},
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  row: {flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8},
  selectedName: {fontFamily:fontSans,fontSize:18,lineHeight:26,color:color.fg},
  conditionChips: { gap: 4 },
  // デザイン（.srow）: ラベルをチップ行の左に同じ行で置く。ラベルは下限28pxで中身に合わせて伸び（文字拡大・英語でも割れない）、チップ行は残りの幅で折り返す
  chipGroupRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // 横長（1440）のデザインは見出しがチップの上。縦積みに戻す
  chipGroupRowStacked: { flexDirection: 'column', alignItems: 'stretch', gap: 4 },
  chipGroupChips: { flex: 1, minWidth: 0 },
  // 縦積み（column）の時は残り幅を取る flex:1 を外す。高さが決まらん親の中で flexBasis 0 にしない
  chipGroupChipsStacked: { flexGrow: 0, flexShrink: 1, flexBasis: 'auto' },
  chipGroupLabel: { fontFamily: fontSans, fontSize: 12, lineHeight: 16, color: color.muted, minWidth: 28, flexShrink: 0 },
  belowChips: { gap: 8, borderTopWidth: 1, borderTopColor: color.line, paddingTop: 12, marginTop: 6 },
  hint: { fontFamily: fontSans, fontSize: 14, lineHeight: 20, color: color.muted },
  note: { fontFamily: fontSans, fontSize: 12, lineHeight: 16, color: color.faint },
  // 凡例の線見本は b173 列4 と同じ 24px 幅・1.5px の線。図の左下に浮かせて、説明欄の高さを食わん。
  // pointerEvents="none" を中身でなく style の座標だけに掛けると Web で効かんので、要素側に書いてある
  legendRow: { position: 'absolute', left: 12, bottom: 12, flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', paddingHorizontal: 6, paddingVertical: 4, borderRadius: 6, backgroundColor: color.bg },
  legendLine: { width: 24, borderTopWidth: 1.5, borderTopColor: color.bone },
  legendLineDraft: { borderTopColor: color.muted, borderStyle: 'dashed' },
  legendText: { fontFamily: fontSans, fontSize: 12, lineHeight: 16, color: color.muted, marginRight: 6 },
  reselect: {
    minHeight:44, justifyContent:'center',
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    backgroundColor: color.raised,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  reselectText: { fontFamily: fontSans, fontSize: 12, lineHeight: 16, color: color.muted },
  // 解除は選択中の主な出口。他の操作ボタンより一段強く見せる
  deselect: {flexDirection:'row',alignItems:'center',gap:6,borderWidth:1,borderColor:color.lineStrong},
  deselectText: { fontFamily: fontSans, fontSize: 13, lineHeight: 20, color: color.fg, flexShrink:1 },
})
