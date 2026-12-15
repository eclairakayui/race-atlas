import atlasStyles from './styles.css?inline'
import { gradeGroups } from './graph-data.ts'

const exportStyles = `
  .png-sheet { background: #f4f6f1; color: #1d2e26; padding: 18px; }
  .png-sheet > header { margin: -18px -18px 14px; background: #172f27; color: #fff; padding: 18px; }
  .png-sheet > header .png-brand { font: 600 23px/1.2 Georgia, serif; margin-bottom: 6px; }
  .png-sheet > header h1 { font-size: 23px; line-height: 1.4; }
  .png-sheet > header .png-filters { font-size: 12px; margin-top: 6px; color: #dde9dd; }
  .png-sheet .matrix-viewport { height: auto; min-height: 0; max-height: none; overflow: visible; --month-width: 65px; --column-width: 153px; }
  .png-sheet .matrix-grid { width: 100%; }
  .png-sheet .matrix-columns, .png-sheet .matrix-corner, .png-sheet .month-heading { position: static; }
  .png-sheet .matrix-cell { padding: 6px; }
  .png-sheet .race-card-name { font-size: 13px; }
  .png-sheet .race-card { min-height: 63px; cursor: default; }
  .png-sheet .status-focus-hint { display: none; }
  .png-sheet .png-legend { display: grid; gap: 6px; padding: 0 0 12px; font-size: 12px; }
  .png-sheet .png-legend ul { display: flex; flex-wrap: wrap; gap: 6px 17px; padding: 0; margin: 0; }
  .png-sheet .png-legend li { display: inline-flex; align-items: center; gap: 5px; }
`

function sheetFor(content: HTMLElement, name: string, year: number, count: number, filters: string) {
  const sheet = document.createElement('div')
  sheet.className = 'png-sheet'
  const style = document.createElement('style')
  style.textContent = atlasStyles.replace(':root', '.png-sheet') + exportStyles
  const header = document.createElement('header')
  const brand = document.createElement('p')
  brand.className = 'png-brand'
  brand.textContent = 'Race Atlas'
  const heading = document.createElement('h1')
  heading.textContent = `${year}年　${name}　·　${count}競走`
  const summary = document.createElement('p')
  summary.className = 'png-filters'
  summary.textContent = filters
  header.append(brand, heading, summary)

  const legend = document.createElement('section')
  legend.className = 'png-legend'
  const grades = document.createElement('ul')
  for (const [key, label] of gradeGroups) {
    const item = document.createElement('li')
    const badge = document.createElement('span')
    badge.className = `grade-tag grade-${key}`
    badge.textContent = label
    item.append(badge)
    grades.append(item)
  }
  legend.append(grades)
  const statuses = content.closest('.atlas-page')?.querySelector('.status-legend ul')
  if (statuses) legend.append(statuses.cloneNode(true))

  const matrix = content.cloneNode(true) as HTMLElement
  matrix.querySelectorAll('.is-active, .is-next, .is-previous').forEach(card => {
    card.classList.remove('is-active', 'is-next', 'is-previous')
    card.querySelector('.relation-flag')?.remove()
    const flags = card.querySelector('.race-card-flags')
    if (!flags?.childElementCount) flags?.remove()
  })
  sheet.append(style, header, legend, matrix)
  return sheet
}

async function renderPng(markup: string, width: number, height: number, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(width * scale))
  canvas.height = Math.max(1, Math.floor(height * scale))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`
  const image = new Image()
  try {
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    await image.decode()
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas unavailable')
    context.drawImage(image, 0, 0)
    if (!context.getImageData(2, 2, 1, 1).data[3] ||
      !context.getImageData(canvas.width - 2, canvas.height - 2, 1, 1).data[3]) {
      throw new Error('Browser did not render the entire matrix')
    }
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(result =>
      result ? resolve(result) : reject(new Error('PNG encoding failed')), 'image/png'))
  } finally {
    image.removeAttribute('src')
    canvas.width = 0
    canvas.height = 0
  }
}

export async function saveMatrixPng(content: HTMLElement, name: string, year: number, count: number, filters: string) {
  const sheet = sheetFor(content, name, year, count, filters)
  const columns = content.querySelectorAll('.distance-heading').length
  const width = Math.max(1240, 101 + 153 * columns)
  sheet.style.width = `${width}px`
  const staging = document.createElement('div')
  staging.style.cssText = 'position:absolute;left:-20000px;top:0;pointer-events:none'
  const shadow = staging.attachShadow({ mode: 'closed' })
  shadow.append(sheet)
  document.body.append(staging)
  let height: number
  let markup: string
  try {
    await document.fonts.ready
    height = Math.ceil(sheet.getBoundingClientRect().height)
    markup = new XMLSerializer().serializeToString(sheet)
  } finally {
    staging.remove()
  }

  const scale = Math.min(2, 8192 / Math.max(width, height), Math.sqrt(15_000_000 / (width * height)))
  let blob: Blob
  let reduced = false
  try {
    blob = await renderPng(markup, width, height, scale)
  } catch {
    reduced = true
    const safeScale = Math.min(scale * 0.75, 4096 / Math.max(width, height), Math.sqrt(4_000_000 / (width * height)))
    blob = await renderPng(markup, width, height, safeScale)
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `Race Atlas ${year} ${name.replace(/[<>:"/\\|?*]/g, '_')}.png`
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  return { reduced }
}
