import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import type { Catalog } from '../../src/domain/catalog.ts'
import { createAtlas } from '../../src/atlas/graph-data.ts'
import { categories, categoryRaces } from '../../src/atlas/matrix-data.ts'

const catalog: Catalog = JSON.parse(readFileSync(new URL('../../data/catalog.json', import.meta.url), 'utf8'))
const atlas = createAtlas(catalog)
const card = (page: Page, id: string) => page.locator(`[data-race-id="${id}"]`)
const categoryPicker = (page: Page) => page.getByRole('combobox', { name: '閲覧カテゴリー', exact: true })
const themePicker = (page: Page) => page.getByRole('combobox', { name: 'テーマ別路線', exact: true })
const viewport = (page: Page) => page.getByLabel('開催月と距離をスクロール', { exact: true })

async function capture(page: Page, name: string) {
  if (!process.env.ATLAS_CAPTURE_SCREENSHOTS) return
  await page.screenshot({ path: `artifacts/phase35-category-review/${name}.png`, animations: 'disabled' })
}

test('desktop renders all 12 basic categories and every theme', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Catalog-wide traversal uses the desktop project.')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('/')
  await expect(page.getByRole('combobox', { name: '開催年度' })).toHaveValue('2027')
  await page.getByRole('combobox', { name: '海外競走の表示範囲' }).selectOption('all')
  await page.getByRole('checkbox', { name: '地方独自重賞を含める' }).check()
  await page.getByRole('checkbox', { name: 'リステッド', exact: true }).check()
  await page.getByRole('checkbox', { name: 'OP', exact: true }).check()
  const covered = new Set<string>()
  for (const category of categories) {
    await categoryPicker(page).selectOption(category.id)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(category.name)
    const expected = categoryRaces(atlas, category, 2027)
    const cards = page.locator('[data-race-id]')
    await expect(cards).toHaveCount(expected.length)
    await expect(page.locator('.overview-counts dd').first()).toHaveText(`${expected.length}件`)
    if (category.sexScope === 'mixed') await expect(page.locator('.race-card .female-flag')).toHaveCount(0)
    const ids = await cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-race-id') ?? '').sort())
    expect(ids).toEqual(expected.map(item => item.id).sort())
    for (const id of ids) covered.add(id)
    if (!expected.length) await expect(page.getByText('この区分には該当競走がありません')).toBeVisible()
  }
  expect(covered.size).toBe(catalog.editions.length)
  await page.getByRole('button', { name: 'テーマ別', exact: true }).click()
  for (const route of catalog.routes.filter(route => route.kind === 'thematic')) {
    await themePicker(page).selectOption(route.id)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(route.name)
    await expect(page.locator('[data-race-id]')).toHaveCount(route.memberships.filter(member => member.year === 2027).length)
  }
  expect(errors).toEqual([])
})

test('desktop filters, styles and captures representative matrices in a light palette', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop screenshots.')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await page.getByRole('checkbox', { name: 'リステッド', exact: true }).check()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('古馬芝牡馬・混合')
  await expect(viewport(page)).toHaveCSS('background-color', 'rgb(248, 250, 247)')
  await expect(page.getByRole('columnheader', { name: /短距離.*1,000–1,499m/ })).toBeVisible()
  await expect(page.getByRole('columnheader', { name: /マイル.*1,500–1,799m/ })).toBeVisible()
  await expect(card(page, 'jra-0019').locator('..')).toHaveAttribute('data-distance-column', 'sprint')
  await expect(card(page, 'jra-0002').locator('..')).toHaveAttribute('data-distance-column', 'mile')
  await capture(page, 'adult-turf-mixed')
  const unknown = page.getByRole('columnheader', { name: /距離未確定/ })
  await expect(unknown).toHaveCount(0)
  await expect(card(page, 'jra-0182').locator('..')).toHaveAttribute('data-distance-column', 'long')
  await expect(card(page, 'jra-0182')).toContainText('(7/26)')
  await categoryPicker(page).selectOption('three-turf')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3歳芝牡馬・混合')
  await expect(card(page, 'jra-0147').locator('..')).toHaveAttribute('data-distance-column', 'sprint')
  await expect(page.getByRole('button', { name: /^桜花賞/ })).toHaveCount(0)
  await expect(card(page, 'jra-0047')).toHaveClass(/grade-gi/)
  const colors = await page.locator('.race-card.grade-gi, .race-card.grade-gii').evaluateAll(nodes =>
    Object.fromEntries(nodes.map(node => [
      node.classList.contains('grade-gi') ? 'gi' : 'gii', getComputedStyle(node).backgroundColor,
    ])),
  )
  expect(colors.gi).not.toBe(colors.gii)
  await expect(card(page, 'jra-0047').locator('..')).toHaveAttribute('data-distance-column', 'middle')
  await capture(page, 'three-turf-mixed')
  await page.getByRole('checkbox', { name: 'GⅠ', exact: true }).uncheck()
  await expect(card(page, 'jra-0047')).toHaveCount(0)
  await page.getByRole('button', { name: 'リセット' }).click()
  await expect(card(page, 'jra-0047')).toBeAttached()
  await page.getByRole('checkbox', { name: 'リステッド', exact: true }).check()
  await page.getByRole('checkbox', { name: 'OP', exact: true }).check()

  await categoryPicker(page).selectOption('adult-dirt')
  await capture(page, 'adult-dirt')
  await categoryPicker(page).selectOption('three-turf-female')
  const fillies = categoryRaces(atlas, categories.find(category => category.id === 'three-turf-female')!, 2027)
  const labelled = fillies.filter(item => item.edition.sexes.state === 'known' && item.edition.sexes.value.join() === 'female')
  await expect(page.locator('.race-card .female-flag')).toHaveCount(labelled.length)
  await capture(page, 'female-route')
  await expect(page.getByRole('button', { name: /^桜花賞/ })).toBeAttached()
  await categoryPicker(page).selectOption('adult-turf-female')
  await page.getByRole('combobox', { name: '海外競走の表示範囲' }).selectOption('all')
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('古馬芝牝馬')
  await expect(page.locator('.race-card:not(.race-card-overseas) .female-flag')).toHaveCount(12)
  await expect(card(page, 'jra-0192').locator('.female-flag')).toHaveText('(牝馬限定)')
  await expect(page.locator('.race-card-overseas .female-flag')).toHaveCount(2)
  await capture(page, 'adult-turf-female')

  await categoryPicker(page).selectOption('juvenile-dirt')
  await expect(card(page, 'jra-0204')).toHaveText(/暫定所属/)
  await expect(page.locator('[data-month="pending"]')).toHaveCount(0)
  await expect(card(page, 'jra-0204').locator('../..')).toHaveAttribute('data-month', '11')
  await card(page, 'jra-0204').hover()
  await expect(page.locator('#race-preview').getByText('関連情報が未登録です。')).toHaveCount(2)
  await page.getByRole('combobox', { name: '開催区分' }).selectOption('jra')
  await page.getByRole('checkbox', { name: '暫定所属を含む' }).uncheck()
  await expect(page.getByText('表示条件に一致する競走がありません')).toBeVisible()
  await page.getByRole('button', { name: 'リセット' }).click()
  await page.getByRole('button', { name: 'テーマ別', exact: true }).click()
  await themePicker(page).selectOption('theme-classic')
  await capture(page, 'thematic')
})

test('desktop hover and keyboard highlight candidates and follow a connection outside the route', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Hover and keyboard use the desktop project.')
  await page.goto('/')
  await page.getByRole('button', { name: 'テーマ別', exact: true }).click()
  await themePicker(page).selectOption('theme-classic')
  const prep = card(page, 'jra-0026')
  const popup = page.locator('#race-preview')
  await prep.hover()
  await expect(popup.getByRole('button', { name: /皐月賞/ })).toHaveText(/公式トライアル・優先出走権/)
  await expect(card(page, 'jra-0047')).toHaveAttribute('data-related', 'next')
  const bounds = (await popup.boundingBox())!
  expect(bounds.x).toBeGreaterThanOrEqual(0)
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(1440)
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(1020)
  await capture(page, 'hover')
  await page.mouse.move(1, 1)
  await expect(popup).toHaveCount(0)
  await expect(card(page, 'jra-0047')).not.toHaveAttribute('data-related', 'next')

  const autumn = card(page, 'jra-0113')
  await autumn.scrollIntoViewIfNeeded()
  await autumn.focus()
  await autumn.press('ArrowDown')
  await expect(popup.getByRole('button', { name: /有馬記念/ })).toHaveText(/2026年資料/)
  await expect(popup.locator('button:focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(popup).toHaveCount(0)
  await expect(autumn).toBeFocused()
  await autumn.press('ArrowDown')
  await expect(card(page, 'jra-0140')).toHaveCount(0)
  await popup.getByRole('button', { name: /有馬記念/ }).click()
  const details = page.getByRole('complementary', { name: /有馬記念/ })
  await expect(details).toBeVisible()
  await expect(card(page, 'jra-0140')).toBeInViewport()
  await expect(details.getByRole('heading', { name: /開催情報/, level: 3 })).toBeVisible()
  await expect(details.getByRole('link').first()).toHaveAttribute('href', /jra\.go\.jp/)
  await details.getByRole('button', { name: /古馬芝/ }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('古馬芝牡馬・混合')
})

test('mobile touch scrolls both axes, keeps headings fixed and opens the race sheet', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch viewport and sheet.')
  await page.goto('/')
  const area = viewport(page)
  await expect(area).toBeVisible()
  await capture(page, 'mobile')
  const cdp = await page.context().newCDPSession(page)
  const box = (await area.boundingBox())!
  const start = { x: Math.round(box.x + box.width - 40), y: Math.round(box.y + 160) }
  async function swipe(dx: number, dy: number) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    for (let step = 1; step <= 5; step += 1) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [
        { x: start.x + step * dx, y: start.y + step * dy },
      ] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await swipe(-25, 0)
  await expect.poll(() => area.evaluate(node => node.scrollLeft)).toBeGreaterThan(35)
  const distance = page.getByRole('columnheader', { name: /開催月/ })
  expect(Math.abs((await distance.boundingBox())!.x - box.x)).toBeLessThan(2)
  await swipe(0, -24)
  await expect.poll(() => area.evaluate(node => node.scrollTop)).toBeGreaterThan(35)
  expect(Math.abs((await distance.boundingBox())!.y - box.y)).toBeLessThan(2)
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)

  await categoryPicker(page).selectOption('three-turf')
  await card(page, 'jra-0026').tap()
  const sheet = page.getByRole('dialog', { name: /弥生賞/ })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('heading', { name: '次走候補' })).toBeVisible()
  await expect(sheet.getByRole('button', { name: '皐月賞' })).toBeVisible()
  await expect(sheet.getByText('優先出走権', { exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: '競走詳細を閉じる' }).tap()
  await expect(sheet).toHaveCount(0)
})

