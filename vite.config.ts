import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { checkPublicData } from './scripts/public-data.ts'

const pageUrl = process.env.ATLAS_PUBLIC_URL

const root = fileURLToPath(new URL('.', import.meta.url))

export default defineConfig(({ mode, command }) => {
  const publication = mode === 'publication'
  if (pageUrl && !publication) throw new Error('Use build:public when configuring a Pages URL')
  const releaseDir = resolve(root, process.env.ATLAS_RELEASE_DIR || 'release-data')
  if (publication && command === 'build') checkPublicData(releaseDir)
  return {
    base: './',
    resolve: { alias: [
      { find: /^@atlas\/catalog\.json(?=\?|$)/, replacement: publication ? resolve(releaseDir, 'catalog.json') : resolve(root, 'data/catalog.json') },
      { find: '@atlas/overseas.json', replacement: publication ? resolve(releaseDir, 'overseas-years.json') : resolve(root, 'data/overseas/history.json') },
    ] },
    plugins: [react(), {
      name: 'race-atlas-public-inputs',
      apply: 'build',
      generateBundle(_options, bundle) {
        const notices = ['react', 'react-dom', 'scheduler', 'lucide-react'].map(name =>
          `${name}\n\n${readFileSync(resolve(root, 'node_modules', name, 'LICENSE'), 'utf8').trim()}`)
        this.emitFile({ type: 'asset', fileName: 'third-party-notices.txt', source: `${notices.join('\n\n')}\n` })
        if (!publication) return
        const policy = resolve(root, 'data/overseas/importance.json').replaceAll('\\', '/')
        const localData = `${resolve(root, 'data').replaceAll('\\', '/')}/`
        for (const output of Object.values(bundle)) {
          if (output.type === 'chunk' && Object.keys(output.modules).some(id => id.startsWith(localData) && id !== policy)) {
            this.error('A private data module was included in the publication bundle')
          }
        }
      },
    }, {
      name: 'race-atlas-social-metadata',
      apply: 'build',
      transformIndexHtml(html) {
        if (!pageUrl) return html
        const url = new URL(pageUrl)
        if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
          throw new Error('ATLAS_PUBLIC_URL must be an HTTPS Pages URL without credentials, a query or a fragment')
        }
        if (!url.pathname.endsWith('/')) url.pathname += '/'
        const image = new URL('og-card.png', url).href
        return {
          html: html.replace('name="twitter:card" content="summary"', 'name="twitter:card" content="summary_large_image"'),
          tags: [
            { tag: 'link', attrs: { rel: 'canonical', href: url.href }, injectTo: 'head' },
            ...Object.entries({ 'og:url': url.href, 'og:image': image, 'og:image:type': 'image/png',
              'og:image:width': '1200', 'og:image:height': '630', 'og:image:alt': 'Race Atlas',
            }).map(([property, content]) => ({ tag: 'meta', attrs: { property, content }, injectTo: 'head' as const })),
            { tag: 'meta', attrs: { name: 'twitter:image', content: image }, injectTo: 'head' },
            { tag: 'meta', attrs: { name: 'twitter:image:alt', content: 'Race Atlas' }, injectTo: 'head' },
          ],
        }
      },
    }],
  }
})
