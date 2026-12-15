import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { allGrades } from '../../src/atlas/view-settings.ts'

const search = (page: Page) => page.getByRole('textbox', { name: '競走名を検索' })
const card = (page: Page, id: string) => page.locator(`[data-race-id="${id}"]`)
const category = (page: Page) => page.getByRole('combobox', { name: '閲覧カテゴリー' })
const host = (page: Page) => page.getByRole('combobox', { name: '開催区分' })
const reference = (page: Page) => page.getByRole('checkbox', { name: '過年度実績による参考競走を表示' })

async function capture(page: Page, name: string) {
  if (process.env.ATLAS_PHASE81_SCREENSHOTS) {
    await page.screenshot({ path: `artifacts/phase81/${name}.png`, animations: 'disabled' })
  }
}

test('desktop searches all collections and temporarily reveals a hidden race without modifying filters', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop keyboard and search images.')
  await page.goto('/')
  await host(page).selectOption('jra')
  await reference(page).uncheck()
  await expect(card(page, 'os-fr-vermeille')).toHaveCount(0)
  await search(page).fill('Ｐｒｉｘ　ＶＥＲＭＥＩＬＬＥ')
  const choice = page.getByRole('list', { name: '検索結果' }).getByRole('button', { name: /ヴェルメイユ賞/ })
  await expect(choice).toContainText('フランス')
  await capture(page, 'race-search')
  await search(page).dispatchEvent('keydown', { key: 'ArrowDown', isComposing: true })
  await expect(search(page)).toBeFocused()
  await search(page).press('ArrowDown')
  await expect(choice).toBeFocused()
  await choice.press('Enter')
  await expect(page.getByRole('complementary', { name: 'ヴェルメイユ賞' })).toBeVisible()
  await expect(card(page, 'os-fr-vermeille')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('選択した競走を一時表示中')).toBeVisible()
  await expect(host(page)).toHaveValue('jra')
  await expect(reference(page)).not.toBeChecked()
  await capture(page, 'race-search-detail')
  await page.getByRole('button', { name: '競走詳細を閉じる' }).click()
  await expect(card(page, 'os-fr-vermeille')).toHaveCount(0)

  await search(page).fill('東京優駿')
  await search(page).press('Enter')
  await expect(category(page)).toHaveValue('three-turf')
  await expect(page.getByRole('complementary', { name: /東京優駿/ })).toBeVisible()
})

test('desktop persists filters, overrides them with a direct URL and copies the current URL', async ({ page, context, isMobile }) => {
  test.skip(isMobile, 'Desktop filter panel and clipboard.')
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/')
  await category(page).selectOption('adult-dirt')
  await host(page).selectOption('local')
  await page.getByRole('checkbox', { name: '地方独自重賞を含める' }).check()
  await page.getByRole('group', { name: '地方競馬の開催地区' }).getByRole('checkbox', { name: '南関東' }).uncheck()
  await page.getByRole('checkbox', { name: 'GⅠ', exact: true }).uncheck()
  await reference(page).uncheck()
  await host(page).selectOption('overseas')
  await page.getByRole('combobox', { name: '国・地域' }).selectOption('HK')
  await page.getByRole('combobox', { name: '海外競走の表示範囲' }).selectOption('all')
  await page.getByRole('button', { name: 'テーマ別', exact: true }).click()
  await page.getByRole('combobox', { name: 'テーマ別路線' }).selectOption('theme-dg-classic')
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'テーマ別路線' })).toHaveValue('theme-dg-classic')
  await expect(host(page)).toHaveValue('overseas')
  await expect(page.getByRole('combobox', { name: '国・地域' })).toHaveValue('HK')
  await expect(page.getByRole('checkbox', { name: 'GⅠ', exact: true })).not.toBeChecked()
  await expect(page.getByRole('combobox', { name: '海外競走の表示範囲' })).toHaveValue('all')
  await expect(reference(page)).not.toBeChecked()

  await page.goto('/?category=adult-dirt&host=local&race=local-0136&local=0&districts=nankan&grade=bad')
  await expect(page.getByRole('complementary', { name: '大高坂賞' })).toBeVisible()
  await expect(card(page, 'local-0136')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('checkbox', { name: '地方独自重賞を含める' })).not.toBeChecked()
  await expect(host(page)).toHaveValue('local')
  await expect(reference(page)).not.toBeChecked()
  await page.getByRole('button', { name: '競走のURLをコピー' }).click()
  const copied = new URL(await page.evaluate(() => navigator.clipboard.readText()))
  expect(copied.searchParams.get('race')).toBe('local-0136')
  expect(copied.searchParams.get('districts')).toBe('nankan')
  expect(copied.searchParams.get('reference')).toBe('0')
  await page.goto('/?theme=invalid&race=invalid&year=not-a-year')
  await expect(page.getByRole('combobox', { name: 'テーマ別路線' })).toHaveValue('theme-dg-classic')
  await expect(host(page)).toHaveValue('overseas')

  await page.getByRole('button', { name: 'リセット' }).click()
  await page.reload()
  await expect(host(page)).toHaveValue('all')
  await expect(reference(page)).toBeChecked()
  await expect(page.getByRole('checkbox', { name: '地方独自重賞を含める' })).not.toBeChecked()
  await expect(page.getByRole('combobox', { name: '海外競走の表示範囲' })).toHaveValue('major')
})

test('OP and L can be enabled independently, restored, shared and temporarily revealed', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Desktop filter panel.')
  const op = page.getByRole('checkbox', { name: 'OP', exact: true })
  const listed = page.getByRole('checkbox', { name: 'リステッド', exact: true })
  await page.goto('/?category=adult-dirt')
  await expect(op).not.toBeChecked()
  await expect(listed).not.toBeChecked()
  await expect(card(page, 'jra-0207')).toHaveCount(0)
  await expect(card(page, 'jra-0185')).toHaveCount(0)

  await op.check()
  await expect(card(page, 'jra-0207')).toBeAttached()
  await expect(card(page, 'jra-0185')).toHaveCount(0)
  await page.reload()
  await expect(op).toBeChecked()
  await expect(listed).not.toBeChecked()

  await page.goto('/?category=adult-dirt&grades=listed')
  await expect(listed).toBeChecked()
  await expect(op).not.toBeChecked()
  await expect(card(page, 'jra-0185')).toBeAttached()
  await expect(card(page, 'jra-0207')).toHaveCount(0)
  await page.getByRole('button', { name: 'リセット' }).click()
  await page.reload()
  await expect(op).not.toBeChecked()
  await expect(listed).not.toBeChecked()

  for (const [id, query] of [['jra-0207', 'ギャラクシーステークス'], ['jra-0185', 'BSN賞']]) {
    await search(page).fill(query)
    await search(page).press('Enter')
    await expect(card(page, id)).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('選択した競走を一時表示中')).toBeVisible()
    await expect(op).not.toBeChecked()
    await expect(listed).not.toBeChecked()
    await page.getByRole('button', { name: '競走詳細を閉じる' }).click()
    await expect(card(page, id)).toHaveCount(0)
  }
})

test('exports a populated full-size PNG beyond the viewport', async ({ page }, testInfo) => {
  await page.goto(`/?category=adult-dirt&local=1&grades=${allGrades.join(',')}`)
  const viewport = page.locator('.matrix-viewport')
  const height = await viewport.evaluate(node => node.clientHeight)
  const downloadPromise = page.waitForEvent('download', { timeout: 18_000 })
  await page.getByRole('button', { name: 'PNG保存' }).click()
  const download = await downloadPromise
  const output = process.env.ATLAS_PHASE81_SCREENSHOTS && testInfo.project.name === 'desktop'
    ? 'artifacts/phase81/matrix-export.png' : testInfo.outputPath('matrix.png')
  await download.saveAs(output)
  const png = await readFile(output)
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(1240)
  expect(png.readUInt32BE(20)).toBeGreaterThan(height * 5)
  expect(png.length).toBeGreaterThan(50_000)
  const colors = await page.evaluate(async base64 => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')!
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, image.width, image.height).data
    let purple = false
    let local = false
    for (let index = 0; index < pixels.length; index += 4) {
      if (pixels[index] === 148 && pixels[index + 1] === 129 && pixels[index + 2] === 180) purple = true
      if (pixels[index] === 240 && pixels[index + 1] === 229 && pixels[index + 2] === 207) local = true
      if (purple && local) break
    }
    const bottom = [...context.getImageData(image.width - 2, image.height - 4, 1, 1).data]
    return { purple, local, bottom }
  }, png.toString('base64'))
  expect(colors).toEqual({ purple: true, local: true, bottom: [244, 246, 241, 255] })
})

test('mobile opens a race from search and can share the detail', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch layout.')
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.goto('/')
  await search(page).fill('香港カップ')
  await expect(page.getByRole('list', { name: '検索結果' })).toBeVisible()
  await capture(page, 'mobile-search')
  await page.getByRole('list', { name: '検索結果' }).getByRole('button', { name: /香港カップ/ }).tap()
  const sheet = page.getByRole('dialog', { name: '香港カップ' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: '競走のURLをコピー' }).tap()
  await expect(sheet.getByRole('textbox', { name: '共有URL' })).toHaveValue(/race=os-hk-cup/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
