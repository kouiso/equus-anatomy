import { expect, test, type Page } from '@playwright/test'
import { waitForCanvasLayout } from './canvas-layout'

/**
 * #5 後肢の関節（下書き）と、手前の肢へ移した後肢の骨。
 * 点の真上を押して、その部位が選ばれることを左右の両方の向きで見る。
 */
const PARTS = [
  ['bone-femur', '大腿骨'],
  ['bone-patella', '膝蓋骨'],
  ['bone-tibia', '脛骨'],
  ['bone-tarsus', '足根骨'],
  ['bone-metatarsus', '中足骨'],
  ['joint-hip', '股関節'],
  ['joint-stifle', '膝関節'],
  ['joint-hock', '足根関節'],
  ['joint-fetlock-hind', '球節（後肢）'],
] as const

async function clickDot(page: Page, id: string) {
  await waitForCanvasLayout(page)
  const box = await page.getByTestId(`marker-dot-${id}`).boundingBox()
  if (!box) throw new Error(`${id} の点の矩形が取れん`)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
}

for (const view of ['left', 'right'] as const) {
  test(`${view}: 後肢の骨5つと関節4つは、点を押すとその部位が選ばれる`, async ({ page }) => {
    test.setTimeout(120_000)
    await page.setViewportSize({ width: 390, height: 844 })
    for (const [id, name] of PARTS) {
      // 1部位ずつ開き直し、前の選択で寄り方が変わった状態を持ち越さん
      await page.goto('/')
      if (view === 'right') await page.getByTestId('chip-right').click()
      await page.getByTestId('chip-skeleton').click()
      await page.getByTestId('marker-dot-hind').waitFor()
      await clickDot(page, 'hind')
      // 場所→部位切替直後のタップは pick-guard で捨てられる(#67)
      await page.waitForTimeout(700)
      await clickDot(page, id)
      await expect(page.getByRole('heading', { level: 2 }), id).toHaveText(name)
      await expect(page.getByTestId(`marker-selected-${id}`), id).toBeVisible()
    }
  })
}
