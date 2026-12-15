import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { checkPublicData } from './public-data.ts'

const sensitivePath = /(?:^|\/)(?:\.jra-work|\.git|\.aws|\.ssh|\.venv|\.cache|\.npm-cache|artifacts|coverage|dist|node_modules|test-results|playwright-report|__pycache__)(?:\/|$)|(?:^|\/)data\/rotation\/|(?:^|\/)docs\/rotation-pilot\/sources-and-matches\.json$|(?:^|\/)\.env(?:\.(?!example$)[^/]*)?$|(?:^|\/)\.(?:netrc|npmrc(?:\.local)?)$|\.(?:pem|key|p12|pfx|pdf|ics|zip|gz|tar|xlsx|har|sqlite3?)$/i
const credential = /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b|\bxox[baprs]-[A-Za-z0-9-]{16,}\b|\bnpm_[A-Za-z0-9]{30,}\b|https?:\/\/[^\s/:@]+:[^\s/@]+@/i
const textFile = /\.(?:md|json|ya?ml|[cm]?js|[cm]?ts|tsx|jsx|py|css|svg|html|txt|csv)$/i
const personalContact = /\b[A-Z0-9._%+-]+@(?!example\.|example.invalid\b)[A-Z0-9.-]+\.[A-Z]{2,}\b|(?:^|[\s"'（])(?:\+81[- ]?|0)(?:[789]0|50)[- (]?\d{4}[- )]?\d{4}\b/im
const repoData = new Set(['release-data/catalog.json', 'release-data/overseas-years.json'])
const root = process.env.ATLAS_RELEASE_DIR || 'release-data'
const repoFiles = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' })
  .split('\0').filter(Boolean)
const unstaged = new Set(execFileSync('git', ['diff', '--name-only', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean))

function scan(file, contents = readFileSync(file, 'utf8')) {
  assert(!credential.test(contents), `Possible credential in ${file}`)
  assert(!personalContact.test(contents), `Possible personal contact information in ${file}`)
  return contents
}

for (const file of new Set(repoFiles)) {
  assert(lstatSync(file).isFile(), `Unexpected non-file in repository: ${file}`)
  assert(!sensitivePath.test(file), `Local-only file in repository: ${file}`)
  assert(!file.startsWith('data/') || file === 'data/overseas/importance.json', `Working dataset in repository: ${file}`)
  assert(!file.startsWith('release-data/') || repoData.has(file), `Unexpected publication file: ${file}`)
  assert(!repoData.has(file) || !unstaged.has(file), `Review both staged and working copies before publishing: ${file}`)
  assert(!/^docs\/(?:.*_REPORT\.md|ROUTE_REVIEW\.md)$/.test(file), `Internal review report in repository: ${file}`)
  assert(!/\.(?:png|svg)$/i.test(file) || /^(?:public\/(?:apple-touch-icon\.png|favicon\.(?:png|svg)|og-card\.png)|branding\/og-card\.svg)$/.test(file), `Unexpected graphic: ${file}`)
  assert(extname(file) !== '.html' || file === 'index.html', `Unexpected HTML in repository: ${file}`)
  if (textFile.test(file) || file === '.gitignore') {
    scan(file)
    if (unstaged.has(file)) scan(file, execFileSync('git', ['show', `:${file}`], { encoding: 'utf8' }))
  }
}

if (repoFiles.some(file => repoData.has(file))) {
  assert([...repoData].every(file => repoFiles.includes(file)), 'Publication catalog and summary must be reviewed together')
  checkPublicData('release-data')
}

if (process.argv.includes('--repo-only')) {
  console.log(`Repository checks passed for ${repoFiles.length} candidates`)
  process.exit(0)
}

const digest = checkPublicData(root)
if (process.argv.includes('--approved')) {
  assert.equal(root, 'release-data', 'Deployment requires committed publication inputs')
  assert.equal(digest, process.env.ATLAS_APPROVED_DATA_SHA256, 'Publication dataset does not match the approved SHA-256')
}

assert.deepEqual(readdirSync('dist').sort(), ['apple-touch-icon.png', 'assets', 'favicon.png', 'favicon.svg', 'index.html', 'og-card.png', 'third-party-notices.txt'])
const assets = readdirSync('dist/assets')
assert(assets.every(name => /^(?:catalog-[\w-]+\.json|[\w-]+\.(?:css|js))$/.test(name)), 'Unexpected generated asset')
const catalogs = assets.filter(name => name.endsWith('.json'))
assert.equal(catalogs.length, 1, 'Expected exactly one public catalog')
assert(readFileSync(join('dist/assets', catalogs[0])).equals(readFileSync(join(root, 'catalog.json'))), 'Built catalog differs from publication input')

const privateHistoryPath = 'data/overseas/history.json'
const privateNames = new Set()
if (existsSync(privateHistoryPath)) {
  const { groups } = JSON.parse(readFileSync(privateHistoryPath, 'utf8'))
  const allowed = readFileSync(join(root, 'catalog.json'), 'utf8')
  for (const { starts } of groups) {
    for (const { horse, trainer } of starts) {
      for (const name of [horse, trainer]) if (name?.length >= 4 && !allowed.includes(name)) privateNames.add(name)
    }
  }
}

for (const file of ['index.html', 'favicon.svg', 'third-party-notices.txt', ...assets.map(name => join('assets', name))]) {
  const contents = scan(join('dist', file))
  assert(!/\.jra-work|sources-and-matches\.json|stats-replay\.json|source-snapshot\.json/.test(contents), `Local input referenced in dist/${file}`)
  if (file.endsWith('.js')) assert(!/\b(?:horse|trainer|startCount):["'`0-9]/.test(contents), `Individual starts in dist/${file}`)
  assert(![...privateNames].some(name => contents.includes(name)), `Individual start name in dist/${file}`)
}

for (const [file, width, height] of [['favicon.png', 64, 64], ['apple-touch-icon.png', 180, 180], ['og-card.png', 1200, 630]]) {
  const png = readFileSync(join('dist', file))
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `Invalid PNG: ${file}`)
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height], `Incorrect PNG size: ${basename(file)}`)
}

console.log(`Release checks passed for ${repoFiles.length} repository candidates and dist/`)
