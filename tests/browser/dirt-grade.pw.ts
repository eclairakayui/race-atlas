import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const card = (page: Page, id: string) => page.locator(`[data-race-id="${id}"]`)
const category = (page: Page) => page.getByRole('combobox', { name: '閲覧カテゴリー', exact: true })
const host = (page: Page) => page.getByRole('combobox', { name: '開催区分', exact: true })

async function capture(page: Page, name: string) {
  if (!process.env.ATLAS_PHASE4_SCREENSHOTS) return
  await page.screenshot({ path: `artifacts/phase4/${name}.png`, animations: 'disabled' })
}

test('desktop displays combined dirt routes, filters hosts and follows a cross-host connection', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop filters and hover.')
  await page.goto('/')
  await category(page).selectOption('adult-dirt')
  await expect(host(page)).toHaveValue('all')
  await expect(card(page, 'nar-0005').locator('..')).toHaveAttribute('data-distance-column', 'mile')
  await expect(card(page, 'jra-0082').locator('..')).toHaveAttribute('data-distance-column', 'mile')
  await expect(card(page, 'nar-0046').locator('.grade-tag')).toHaveText('GⅠ')
  await expect(card(page, 'nar-0040').locator('.grade-tag')).toHaveText('JpnⅠ')
  expect(await card(page, 'nar-0046').evaluate(element => getComputedStyle(element).backgroundColor))
    .toBe(await card(page, 'nar-0040').evaluate(element => getComputedStyle(element).backgroundColor))
  await capture(page, 'adult-dirt-mixed')
  await page.getByRole('checkbox', { name: 'GⅠ', exact: true }).uncheck()
  await expect(card(page, 'nar-0046')).toHaveCount(0)
  await expect(card(page, 'nar-0040')).toHaveCount(0)
  await page.getByRole('button', { name: 'リセット' }).click()
  await host(page).selectOption('jra')
  await expect(card(page, 'nar-0005')).toHaveCount(0)
  await expect(card(page, 'jra-0082')).toBeAttached()
  await host(page).selectOption('local')
  await expect(card(page, 'jra-0082')).toHaveCount(0)
  await expect(card(page, 'nar-0005').getByText('地方', { exact: true })).toBeAttached()

  await host(page).selectOption('all')
  await category(page).selectOption('adult-dirt-female')
  await expect(card(page, 'nar-0002').getByText('牝馬限定')).toBeAttached()
  await capture(page, 'adult-dirt-female')
  await category(page).selectOption('juvenile-dirt')
  await page.getByRole('checkbox', { name: 'OP', exact: true }).check()
  await expect(card(page, 'nar-0036').getByText('牝馬限定')).toBeAttached()
  await expect(card(page, 'jra-0204').getByText('暫定所属')).toBeAttached()
  await viewportScreenshot(page, 'juvenile-dirt')

  await page.getByRole('button', { name: 'テーマ別', exact: true }).click()
  await page.getByRole('combobox', { name: 'テーマ別路線' }).selectOption('theme-dg-classic')
  await page.getByRole('checkbox', { name: 'リステッド', exact: true }).check()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3歳ダート三冠')
  await expect(page.locator('.race-card')).toHaveCount(9)
  await capture(page, 'dirt-triple-crown')
  const popup = page.locator('#race-preview')
  await card(page, 'jra-0053').hover()
  await expect(popup.getByRole('button', { name: /東京ダービー/ })).toHaveText(/優先出走権（2026年資料）/)
  await expect(card(page, 'nar-0017')).toHaveAttribute('data-related', 'next')
  await capture(page, 'cross-host-rotation')
  await host(page).selectOption('jra')
  await card(page, 'jra-0053').hover()
  await popup.getByRole('button', { name: /東京ダービー/ }).click()
  await expect(host(page)).toHaveValue('all')
  const detail = page.getByRole('complementary', { name: '東京ダービー' })
  await expect(detail).toBeVisible()
  await expect(detail.getByText('特別区競馬組合')).toBeAttached()
  await detail.getByRole('button', { name: 'ユニコーンS' }).click()
  await expect(page.getByRole('complementary', { name: /ユニコーンステークス/ })).toBeVisible()
})

async function viewportScreenshot(page: Page, name: string) {
  await page.locator('.matrix-viewport').evaluate(node => { node.scrollTop = node.scrollHeight })
  await capture(page, name)
}

test('mobile distinguishes local races and opens a local race sheet by touch', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch viewport.')
  await page.goto('/')
  await category(page).selectOption('adult-dirt')
  await expect(card(page, 'nar-0007').getByText('地方', { exact: true })).toBeAttached()
  await capture(page, 'mobile')
  await card(page, 'nar-0007').tap()
  const detail = page.getByRole('dialog', { name: '黒船賞' })
  await expect(detail).toBeVisible()
  await expect(detail.getByText('高知県競馬組合')).toBeAttached()
  await expect(detail.getByRole('link', { name: 'NAR ダートグレード競走年間一覧' }).first())
    .toHaveAttribute('href', /keiba\.go\.jp\/dirtgraderace\/2027/)
})

