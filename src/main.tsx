import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './atlas/styles.css'
import catalogUrl from '@atlas/catalog.json?url'
import type { Catalog } from './domain/catalog.ts'

const root = document.getElementById('root')
if (!root) throw new Error('Missing React root')

const mount = createRoot(root)

async function start() {
  mount.render(<main className="atlas-boot" role="status">競走カタログを読み込んでいます。</main>)
  try {
    const [response, { App }] = await Promise.all([fetch(catalogUrl), import('./atlas/App.tsx')])
    if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`)
    const catalog: Catalog = await response.json()
    mount.render(<StrictMode><App catalog={catalog} /></StrictMode>)
  } catch {
    mount.render(
      <main className="atlas-boot">
        <p role="alert">競走カタログを読み込めませんでした。</p>
        <button type="button" onClick={() => void start()}>再読み込み</button>
      </main>,
    )
  }
}

void start()
