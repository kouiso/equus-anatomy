import { expect, test, type Page } from '@playwright/test'
import { waitForCanvasLayout } from './canvas-layout'

/**
 * #215 生殖器と尿道。雌・雄は内臓の図だけの向きで、場所の区分を置かず、開くとすぐ部位を選ぶ。
 */
const chip = (page: Page, name: string) => page.getByRole('radio', { name, exact: true })

const shownPartIds = (page: Page) =>
  page.locator('[data-testid^="part-organ-"]').evaluateAll((nodes) => nodes.map((n) => n.getAttribute('data-testid')!.slice('part-'.length)).sort())

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('anatomy-svg')).toBeVisible()
})

test('雌と雄は内臓の層だけで選べ、それぞれの部位が出る (#215)', async ({ page }) => {
  // 開いた直後は筋肉の層。雌雄は絵が無いので向きの行に出ない
  await expect(chip(page, '雌')).toHaveCount(0)
  await expect(chip(page, '雄')).toHaveCount(0)

  await chip(page, '内臓').click()
  await chip(page, '雌').click()
  await expect(page.getByTestId('view-status')).toHaveText('雌 · 内臓')
  await expect.poll(() => shownPartIds(page)).toEqual([
    'organ-cervix', 'organ-ovary', 'organ-urethra', 'organ-uterine-body', 'organ-uterine-horn', 'organ-uterine-tube', 'organ-vagina', 'organ-vulva',
  ])
  // 雌の向きでは、内臓以外の層へは替えられない
  await expect(chip(page, '筋肉')).toBeDisabled()
  await expect(chip(page, '骨格')).toBeDisabled()
  await expect(chip(page, '皮膚')).toBeDisabled()

  await chip(page, '雄').click()
  await expect(page.getByTestId('view-status')).toHaveText('雄 · 内臓')
  await expect.poll(() => shownPartIds(page)).toEqual([
    'organ-bulbourethral-gland', 'organ-ductus-deferens', 'organ-epididymis', 'organ-penis', 'organ-prostate', 'organ-testis', 'organ-urethra',
  ])
})

test('雄の点を押すと名前と1行が出て、はたらきの空欄は出ない (#215)', async ({ page }) => {
  await chip(page, '内臓').click()
  await chip(page, '雄').click()
  await page.getByTestId('marker-organ-testis').click()
  await expect(page.getByRole('heading', { name: '精巣', exact: true })).toBeVisible()
  await expect(page.getByText('精子を作る左右一対の器官。')).toBeVisible()
  await expect(page.getByTestId('detail-function')).toHaveCount(0)
})

test('図鑑から陰茎を開くと雄の図へ着地する (#215)', async ({ page }) => {
  await page.goto('/catalog/organ-penis')
  await page.getByTestId('open-on-map').click()
  await expect(chip(page, '雄')).toBeChecked()
  await expect(page.getByTestId('marker-selected-organ-penis')).toBeVisible()
})

test('図に無い乳腺と精管膨大部は、位置を置かない理由が図鑑に出る (#215)', async ({ page }) => {
  await page.goto('/catalog/organ-mammary-gland')
  await expect(page.getByTestId('detail-note')).toContainText('乳腺が描かれていない')
  await expect(page.getByTestId('open-on-map')).toHaveCount(0)
  await page.goto('/catalog/organ-ampulla')
  await expect(page.getByTestId('detail-note')).toContainText('膨大部の範囲')
  await expect(page.getByTestId('open-on-map')).toHaveCount(0)
})

test('390px の内臓の層では、雌雄を含む向きの6つが欄の中でスクロール無しに出る (#215)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await chip(page, '内臓').click()
  for (const name of ['左側望', '右側望', '正面', '後面', '雌', '雄']) await expect(chip(page, name)).toBeInViewport({ ratio: 1 })
  const scroll = await page.getByTestId('anatomy-panel-scroll').evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight }))
  expect(scroll.scroll).toBeLessThanOrEqual(scroll.client)
})

test('320px の雄の図で、副精巣の点を押すと副精巣が選ばれる (#215)', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.reload()
  await chip(page, '内臓').click()
  await chip(page, '雄').click()
  // 上段の「表示条件」が点を覆っていると、押した先が表示条件の画面になる
  const dot = page.getByTestId('marker-dot-organ-epididymis')
  await expect(dot).toBeVisible()
  await waitForCanvasLayout(page)
  const box = (await dot.boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(page.getByRole('heading', { name: '副精巣', exact: true })).toBeVisible()
  await expect(page).not.toHaveURL(/overlay/)
})
