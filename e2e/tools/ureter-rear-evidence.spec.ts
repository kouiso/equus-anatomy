import { mkdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { waitForCanvasLayout } from '../canvas-layout'

/**
 * #215 後面・内臓の尿管（下書き）の証跡を撮る道具。検証の本体は e2e/*.spec.ts と src/core/data/*.test.ts。
 *
 *   EQUUS_EVIDENCE_DIR=doc/evidence/215-ureter-rear EQUUS_SHOT_PREFIX=after pnpm exec playwright test \
 *     --config playwright.shots.config.ts e2e/tools/ureter-rear-evidence.spec.ts --trace off
 *
 * 「前」は develop の写し、「後」は作業ブランチの写しを同じ手順で撮る。前には尿管が無いので、選ぶ段は飛ばす。
 * 部位の点は場所を選んでから出るので、体幹の点を押して寄ってから撮る。
 */
const OUT = process.env.EQUUS_EVIDENCE_DIR ?? 'test-results/ureter-rear-evidence'
const PREFIX = process.env.EQUUS_SHOT_PREFIX ?? 'run'

test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP' })

test('後面・内臓の尿管（証跡撮り）', async ({ page }) => {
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
  await page.goto('/')
  await page.getByTestId('chip-rear').click()
  await page.getByTestId('chip-organs').click()
  await page.getByTestId('marker-dot-tail').waitFor()
  await shot('rear-organs')

  await tap('marker-dot-trunk')
  await expect(page.getByTestId('marker-dot-organ-kidney')).toBeVisible()
  await shot('trunk-selected')

  await page.getByTestId('part-selector').click()
  await shot('part-list')
  await page.getByTestId('overlay-close').click()
  // 閉じた直後は部位の点がまだ出ていないので、腎臓の点が戻るのを待ってから尿管の有無を見る
  await expect(page.getByTestId('marker-dot-organ-kidney')).toBeVisible()

  // 前は尿管が無いので、ここで終わる
  if ((await page.getByTestId('marker-dot-organ-ureter').count()) === 0) return
  await tap('marker-dot-organ-ureter')
  await expect(page.getByRole('heading', { level: 2 })).toHaveText('尿管')
  await shot('ureter-selected')
})
