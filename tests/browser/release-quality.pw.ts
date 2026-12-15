import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, isAbsolute, relative, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { allGrades } from '../../src/atlas/view-settings.ts'

test.skip(!process.env.ATLAS_PRODUCTION, 'Production-only verification using dist.')

const prefix = '/race-atlas/'
const root = resolve('dist')
const contentTypes: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
}
const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith(prefix)) throw new Error('Not found')
    const path = resolve(root, decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html')
    const loc = relative(root, path)
    if (isAbsolute(loc) || loc.startsWith('..')) throw new Error('Not found')
    const contents = await readFile(path)
    response.writeHead(200, { 'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream' })
    response.end(contents)
  } catch {
    response.writeHead(404).end()
  }
})
let origin = ''
test.beforeAll(async () => {
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', done)
  })
  const address = server.address()
  if (typeof address !== 'object' || !address) throw new Error('Static test server unavailable')
  origin = `http://127.0.0.1:${address.port}${prefix}`
})
test.afterAll(async () => {
  if (server.listening) await new Promise<void>((done, fail) => server.close(error => error ? fail(error) : done()))
})

const category = (page: Page) => page.getByRole('combobox', { name: '閲覧カテゴリー' })
const race = (page: Page, id: string) => page.locator(`[data-race-id="${id}"]`)
const viewport = (page: Page) => page.getByLabel('開催月と距離をスクロール')

async function capture(page: Page, name: string) {
  if (process.env.ATLAS_PHASE82_SCREENSHOTS) {
    await page.screenshot({ path: `artifacts/phase82/${name}.png`, animations: 'disabled' })
  }
}

test('PC built assets load under a subdirectory and help shares the legend', async ({ page, isMobile, browserName }, testInfo) => {
  test.skip(isMobile, 'Desktop path, help, sources and measurements.')
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.on('requestfailed', request => errors.push(request.url()))
  await page.goto(origin)
  await expect(page).toHaveTitle('Race Atlas - 競馬路線図')
  await expect(page.locator('html')).toHaveAttribute('lang', 'ja')
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', 'Race Atlas - 競馬路線図')
  for (const icon of ['favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'og-card.png']) {
    expect((await page.request.get(new URL(icon, page.url()).href)).ok()).toBe(true)
  }
  await expect(page.locator('link[rel="icon"]')).toHaveCount(2)
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute('href', /apple-touch-icon\.png$/)
  await expect(page.locator('.brand-mark img')).toBeVisible()
  expect(await page.locator('.brand-mark img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true)
  if (process.env.ATLAS_PUBLIC_URL) {
    const url = new URL(process.env.ATLAS_PUBLIC_URL)
    if (!url.pathname.endsWith('/')) url.pathname += '/'
    const image = new URL('og-card.png', url).href
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', url.href)
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', url.href)
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', image)
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200')
    await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute('content', '630')
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image')
    await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute('content', image)
  } else {
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(0)
  }
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('古馬芝牡馬・混合')
  const first = await page.evaluate(() => Math.round(performance.now()))
  await capture(page, 'desktop')
  const helpButton = page.getByRole('button', { name: '使い方', exact: true })
  await helpButton.click()
  const help = page.getByRole('dialog', { name: '使い方' })
  await expect(help).toBeVisible()
  await expect(help.getByText('括弧付きの開催情報・格付けは過年度の参考値')).toBeVisible()
  await capture(page, 'guide')
  await page.keyboard.press('Escape')
  await expect(helpButton).toBeFocused()

  await page.locator('.status-legend summary').click()
  await expect(page.locator('.status-legend ul')).toBeVisible()
  await capture(page, 'legend')
  await page.getByRole('button', { name: /データと出典/ }).click()
  const data = page.getByRole('dialog', { name: 'データと出典' })
  await expect(data).toBeVisible()
  await expect(data.locator('time[datetime="2026-12-15"]')).toHaveCount(2)
  const sourceLink = process.env.ATLAS_PUBLIC_BUILD ? 'JRA' : 'JRA 2027年度競馬番組'
  await expect(data.getByRole('link', { name: sourceLink, exact: true }).first()).toHaveAttribute('href', /^https:\/\/www\.jra\.go\.jp\//)
  await expect(data.getByText(/公式サービスではありません/)).toBeVisible()
  await capture(page, 'sources')
  await data.getByRole('button', { name: /閉じる/ }).click()

  const categoryStarted = performance.now()
  await category(page).selectOption('adult-dirt')
  await expect(race(page, 'nar-0007')).toBeAttached()
  const categoryMs = Math.round(performance.now() - categoryStarted)
  const filterStarted = performance.now()
  await page.getByRole('combobox', { name: '海外競走の表示範囲' }).selectOption('all')
  await page.getByRole('checkbox', { name: '地方独自重賞を含める' }).check()
  await page.getByRole('checkbox', { name: 'リステッド', exact: true }).check()
  await page.getByRole('checkbox', { name: 'OP', exact: true }).check()
  await expect(page.locator('.race-card')).toHaveCount(190)
  const filterMs = Math.round(performance.now() - filterStarted)
  const searchStarted = performance.now()
  await page.getByRole('textbox', { name: '競走名を検索' }).fill('東京優駿')
  await expect(page.getByRole('list', { name: '検索結果' }).getByRole('button', { name: /東京優駿/ })).toBeVisible()
  const searchMs = Math.round(performance.now() - searchStarted)
  await page.getByRole('textbox', { name: '競走名を検索' }).press('Escape')
  const hoverStarted = performance.now()
  await race(page, 'nar-0007').hover()
  await expect(page.locator('#race-preview')).toBeVisible()
  const hoverMs = Math.round(performance.now() - hoverStarted)
  const contrast = await page.locator('.race-card .grade-tag').evaluateAll(nodes => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const context = canvas.getContext('2d')!
    function luminance(color: string) {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, value => {
        const channel = value / 255
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const pairs = new Map<string, number>()
    for (const node of nodes) {
      const { color, backgroundColor } = getComputedStyle(node)
      const key = `${color} / ${backgroundColor}`
      if (pairs.has(key)) continue
      const foreground = luminance(color)
      const background = luminance(backgroundColor)
      pairs.set(key, (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05))
    }
    return Math.min(...pairs.values())
  })
  expect(contrast).toBeGreaterThanOrEqual(4.5)
  await page.reload()
  await expect(category(page)).toHaveValue('adult-dirt')
  await expect(page.locator('.race-card')).toHaveCount(190)
  await page.goto(`${origin}?theme=invalid&race=invalid`)
  await expect(category(page)).toHaveValue('adult-dirt')
  await page.goto(`${origin}?race=nar-0033`)
  await expect(page.getByRole('complementary', { name: 'ジャパンダートクラシック' })).toBeVisible()
  if (process.env.ATLAS_PUBLIC_BUILD) {
    await page.goto(`${origin}?race=os-hk-cup`)
    await expect(page.getByText('公開版には年度別の集計を掲載しています。')).toBeVisible()
    await expect(page.getByText('年度別の出走馬と出典')).toHaveCount(0)
  }
  expect(errors).toEqual([])
  const metrics = { browser: process.env.ATLAS_BROWSER ?? browserName, firstMs: first, categoryMs, filterMs, searchMs, hoverMs,
    minGradeContrast: Math.round(contrast * 100) / 100 }
  await testInfo.attach('performance', { body: JSON.stringify(metrics), contentType: 'application/json' })
  if (process.env.ATLAS_PHASE82_SCREENSHOTS || process.env.ATLAS_PHASE82_METRICS) {
    await mkdir('.jra-work/phase82', { recursive: true })
    await writeFile(`.jra-work/phase82/${metrics.browser}-performance.json`, JSON.stringify(metrics))
  }
})

test('touch at iPhone widths keeps headings fixed, details accessible and the page within its width', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Touch viewport.')
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto(`${origin}?theme=theme-dg-classic`)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('3歳ダート三冠')
  await expect(page.getByRole('combobox', { name: 'テーマ別路線' })).toBeVisible()
  const layout = await viewport(page).evaluate(node => {
    const left = node.querySelector('.matrix-corner')!.getBoundingClientRect().left
    const top = node.querySelector('.matrix-columns')!.getBoundingClientRect().top
    node.scrollLeft = 220
    node.scrollTop = 240
    return { pageWidth: document.documentElement.scrollWidth, scroll: node.scrollLeft,
      left, pinned: node.querySelector('.matrix-corner')!.getBoundingClientRect().left,
      scrollTop: node.scrollTop, top, pinnedTop: node.querySelector('.matrix-columns')!.getBoundingClientRect().top }
  })
  expect(layout.pageWidth).toBe(375)
  expect(layout.scroll).toBeGreaterThan(0)
  expect(layout.left).toBeCloseTo(layout.pinned, 0)
  expect(layout.scrollTop).toBeGreaterThan(0)
  expect(layout.top).toBeCloseTo(layout.pinnedTop, 0)
  await viewport(page).evaluate(node => { node.scrollLeft = 220; node.scrollTop = 0 })
  await capture(page, 'phone')
  const filters = page.locator('summary').filter({ hasText: '表示フィルター' })
  await filters.tap()
  const local = page.getByRole('checkbox', { name: '地方独自重賞を含める' })
  await local.check()
  await expect(local).toBeChecked()
  await local.uncheck()
  await filters.tap()
  await page.setViewportSize({ width: 844, height: 390 })
  await page.getByRole('textbox', { name: '競走名を検索' }).fill('ジャパンダートクラシック')
  await page.getByRole('list', { name: '検索結果' }).getByRole('button', { name: /ジャパンダートクラシック/ }).tap()
  const detail = page.getByRole('dialog', { name: 'ジャパンダートクラシック' })
  await expect(detail).toBeVisible()
  await detail.getByRole('button', { name: /URLをコピー/ }).tap()
  await expect(detail.getByRole('status')).toHaveText(/自動でコピーできませんでした/)
  await expect(detail.getByRole('textbox', { name: '共有URL' })).toHaveValue(/race=nar-0033/)
  await detail.getByRole('button', { name: '競走詳細を閉じる' }).tap()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(844)
})

test('long PNG downloads from the production build and uses resize and error paths', async ({ page, isMobile }, testInfo) => {
  await page.goto(`${origin}?category=adult-dirt&local=1&overseas=all&grades=${allGrades.join(',')}`)
  await expect(page.locator('.race-card')).toHaveCount(190)
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'PNG保存' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('Race Atlas 2027 古馬ダート牡馬・混合.png')
  const path = process.env.ATLAS_PHASE82_SCREENSHOTS && !isMobile ? 'artifacts/phase82/matrix-190.png' : testInfo.outputPath('matrix.png')
  await download.saveAs(path)
  const png = await readFile(path)
  expect(png.readUInt32BE(20)).toBeLessThanOrEqual(8192)
  expect(png.readUInt32BE(20)).toBeGreaterThan(4500)
  expect(png.length).toBeGreaterThan(100_000)
  if (isMobile) return

  await page.evaluate(() => {
    const encode = HTMLCanvasElement.prototype.toBlob
    let calls = 0
    HTMLCanvasElement.prototype.toBlob = function (callback, type, ...quality) {
      if (calls++ === 0) callback(null)
      else encode.call(this, callback, type, ...quality)
    }
  })
  const retry = page.waitForEvent('download')
  await page.getByRole('button', { name: 'PNG保存' }).click()
  const smaller = await retry
  await smaller.saveAs(testInfo.outputPath('reduced.png'))
  expect((await readFile(testInfo.outputPath('reduced.png'))).readUInt32BE(20)).toBeLessThanOrEqual(4096)
  await expect(page.getByText('図全体を縮小してPNGを保存しました。')).toBeVisible()

  await page.evaluate(() => { HTMLCanvasElement.prototype.toBlob = callback => callback(null) })
  await page.getByRole('button', { name: 'PNG保存' }).click()
  await expect(page.getByText(/PNGを作成できませんでした/)).toBeVisible()
})

test('production contents only include the intended catalog and assets', async ({ isMobile }) => {
  test.skip(isMobile, 'One asset audit per browser channel.')
  expect((await readdir(root)).sort()).toEqual(['apple-touch-icon.png', 'assets', 'favicon.png', 'favicon.svg', 'index.html', 'og-card.png', 'third-party-notices.txt'])
  const assets = await readdir(resolve(root, 'assets'))
  expect(assets.every(asset => /^(?:catalog-[\w-]+\.json|[\w-]+\.(?:css|js))$/.test(asset))).toBe(true)
  const dataFiles = assets.filter(asset => asset.endsWith('.json'))
  expect(dataFiles).toHaveLength(1)
  const catalog = await readFile(resolve(root, 'assets', dataFiles[0]))
  const input = process.env.ATLAS_PUBLIC_BUILD ? resolve(process.env.ATLAS_RELEASE_DIR || 'release-data', 'catalog.json') : 'data/catalog.json'
  expect(catalog.equals(await readFile(input))).toBe(true)
  for (const asset of assets.filter(name => name.endsWith('.js'))) {
    const text = await readFile(resolve(root, 'assets', asset), 'utf8')
    expect(/\.jra-work|pilot\.json|stats-replay\.json|source-snapshot\.json|BEGIN [A-Z ]*PRIVATE KEY|AKIA[A-Z0-9]{16}/.test(text), asset).toBe(false)
  }
})
