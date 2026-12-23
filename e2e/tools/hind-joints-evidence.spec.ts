import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { waitForCanvasLayout } from '../canvas-layout'

/**
 * #5 後肢の関節（下書き）と、手前の肢へ移した後肢の骨の証跡を撮る道具。検証の本体は e2e/hind-joints.spec.ts と src/core/data/*.test.ts。
 *
 *   EQUUS_EVIDENCE_DIR=doc/evidence/5-hind-joints EQUUS_SHOT_PREFIX=after pnpm exec playwright test \
 *     --config playwright.shots.config.ts e2e/tools/hind-joints-evidence.spec.ts --trace off
 *
 * 「前」は develop の写し、「後」は作業ブランチの写しを同じ手順で撮る。前には膝関節が無いので、その段は飛ばす。
 */
const OUT = process.env.EQUUS_EVIDENCE_DIR ?? 'test-results/hind-joints-evidence'
const PREFIX = process.env.EQUUS_SHOT_PREFIX ?? 'run'

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP' })

test('骨格の後肢の骨と関節（証跡撮り）', async ({ page }) => {
  test.setTimeout(120_000)
  mkdirSync(OUT, { recursive: true })
  const shot = async (name: string) => {
    await page.waitForTimeout(800)
    await page.screenshot({ path: `${OUT}/${PREFIX}-${name}-390.png`, fullPage: true })
  }
  const tap = async (testId: string) => {
    await waitForCanvasLayout(page)
    const box = await page.getByTestId(testId).first().boundingBox()
    if (!box) throw new Error(`${testId} の矩形が取れん`)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  const openHind = async (view: 'left' | 'right') => {
    await page.goto('/')
    if (view === 'right') await page.getByTestId('chip-right').click()
    await page.getByTestId('chip-skeleton').click()
    await page.getByTestId('marker-dot-hind').waitFor()
    await tap('marker-dot-hind')
    await expect(page.getByTestId('marker-dot-bone-femur')).toBeVisible()
    // 場所→部位切替直後のタップは pick-guard で捨てられる(#67)
    await page.waitForTimeout(700)
    // 場所を選んだだけでは馬全体がほぼ見えたままなので、1段寄ってから後肢が中ほどに来るまで図を引く
    await page.getByTestId('zoom-in').click()
    await page.waitForTimeout(700)
    await waitForCanvasLayout(page)
    const canvas = await page.getByTestId('anatomy-svg').boundingBox()
    if (!canvas) throw new Error('図の矩形が取れん')
    const y = canvas.y + canvas.height / 2
    const toward = view === 'left' ? -1 : 1
    const from = canvas.x + canvas.width / 2 - toward * 110
    await page.mouse.move(from, y)
    await page.mouse.down()
    await page.mouse.move(from + toward * 220, y, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(700)
  }

  await openHind('left')
  await shot('left-hind')

  await tap('marker-dot-bone-femur')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('大腿骨')
  await shot('left-femur-selected')

  await openHind('left')
  // 前は膝関節が無いので、この段は飛ばす
  if ((await page.getByTestId('marker-dot-joint-stifle').count()) > 0) {
    await tap('marker-dot-joint-stifle')
    await expect(page.getByRole('heading', { level: 2 })).toHaveText('膝関節')
    await shot('left-stifle-selected')
  }

  await openHind('right')
  await shot('right-hind')
})
