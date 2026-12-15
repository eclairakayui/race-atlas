import { useState } from 'react'
import { Link2 } from 'lucide-react'

export function ShareView({ getUrl, race = false }: { getUrl: () => string; race?: boolean }) {
  const [status, setStatus] = useState('')
  const [fallback, setFallback] = useState(false)

  async function copy() {
    const url = getUrl()
    try {
      await navigator.clipboard.writeText(url)
      setStatus('共有URLをコピーしました')
      setFallback(false)
    } catch {
      setStatus('自動でコピーできませんでした。URLを選択してコピーしてください。')
      setFallback(true)
    }
  }

  return <div className="share-tools">
    <button type="button" className="quiet-button share-button" onClick={() => { void copy() }}>
      <Link2 size={15} aria-hidden />{race ? '競走のURLをコピー' : '共有URLをコピー'}
    </button>
    {status && <p role="status">{status}</p>}
    {fallback && <input className="share-fallback" aria-label="共有URL" readOnly value={getUrl()}
      onFocus={event => event.currentTarget.select()} />}
  </div>
}
