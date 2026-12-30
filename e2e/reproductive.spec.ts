import { expect, test, type Page } from '@playwright/test'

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
  // 開いた直後は筋肉の層。絵が無いので雌雄は押せない
  await expect(chip(page, '雌')).toBeDisabled()
  await expect(chip(page, '雄')).toBeDisabled()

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
  await page.getByRole('button', { name: '解剖図で位置を見る' }).click()
  await expect(chip(page, '雄')).toBeChecked()
  await expect(page.getByTestId('marker-selected-organ-penis')).toBeVisible()
})

test('図に無い乳腺と精管膨大部は、位置を置かない理由が図鑑に出る (#215)', async ({ page }) => {
  await page.goto('/catalog/organ-mammary-gland')
  await expect(page.getByTestId('detail-note')).toContainText('乳腺が描かれていない')
  await expect(page.getByRole('button', { name: '解剖図で位置を見る' })).toHaveCount(0)
  await page.goto('/catalog/organ-ampulla')
  await expect(page.getByTestId('detail-note')).toContainText('膨大部の範囲')
})
