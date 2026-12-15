import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { catalogUpdates, latestCatalogUpdate } from './catalog-updates.ts'
import { StatusLegendItems } from './race-status.tsx'

function Usage() {
  return <>
    <p>中央・地方・海外の競走を、開催時期と距離別に閲覧できる競馬路線図です。</p>
    <section>
      <h3>路線を選ぶ</h3>
      <p>縦が開催月、横が距離区分です。基本路線は年齢・馬場などで、テーマ別路線は三冠や開催シリーズなどで競走をまとめています。</p>
      <p>表示フィルターで地方独自重賞を追加し、海外競走を主要のみ・すべてから選べます。</p>
    </section>
    <section>
      <h3>カードの読み方</h3>
      <p>背景色と文字で格付けを示します。海外競走は右上のラベルで開催国・地域を確認できます。</p>
      <StatusLegendItems />
    </section>
    <section>
      <h3>競走を開く・共有する</h3>
      <p>PCではカードにポインターを重ねるか、カードにフォーカスして↓キーを押すと関連競走を確認できます。クリックやタップでは詳細を開きます。</p>
      <p>検索で競走を開き、「共有URLをコピー」で表示を共有できます。「PNG保存」はスクロール範囲外を含む図全体を保存します。</p>
    </section>
  </>
}

function DataInfo({ year }: { year: number }) {
  const updates = catalogUpdates[year] ?? []
  return <>
    <p>{year}年の競走データを表示しています。</p>
    <dl className="catalog-sources">
      {updates.map(update => <div key={update.label}>
        <dt>{update.label}</dt>
        <dd><time dateTime={update.date}>{update.date}</time>
          <ul>{update.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noreferrer">{source.label}</a></li>)}</ul>
        </dd>
      </div>)}
    </dl>
    {updates.length === 0 && <p>この年度の更新記録は未登録です。</p>}
    <section>
      <h3>収録と参考情報</h3>
      <p>中央は重賞・リステッド・選定したオープン競走、地方はダートグレード競走と地方独自重賞を収録しています。海外は日本調教馬の遠征実績や公式番組をもとに選定しています。</p>
      <p>当年度の公表値と過年度の参考値は、カードや競走詳細で区別しています。日程・開催条件は公表後に変更される場合があります。</p>
      {import.meta.env.MODE === 'publication' && <p>公開版では、出走条件と関連競走の根拠の一部、および個別の遠征記録を省略しています。</p>}
    </section>
    <section>
      <h3>関連競走の根拠</h3>
      <p>公式トライアルや優先出走権、選定参考など、接続の種類・根拠・出典を競走詳細で確認できます。実出走の頻度を調べる分析は準備段階です。</p>
    </section>
    <p>Race Atlasは独立した参考資料です。JRA・NAR・海外競馬主催者の公式サービスではありません。正式な開催情報は各主催者の発表をご確認ください。</p>
  </>
}

export function AtlasInfo({ year, data = false }: { year: number; data?: boolean }) {
  const [open, setOpen] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const heading = useId()
  const latest = latestCatalogUpdate(year)
  const title = data ? 'データと出典' : '使い方'
  useEffect(() => {
    if (open && !dialog.current?.open) dialog.current?.showModal()
  }, [open])
  return <>
    <button ref={opener} type="button" className={data ? 'catalog-info-link' : 'header-help'}
      onClick={() => setOpen(true)}>
      {data && latest ? <>データと出典 <span className="catalog-update-label">最終更新 <time dateTime={latest}>{latest}</time></span></> : title}
    </button>
    {open && <dialog ref={dialog} className="atlas-info-dialog" aria-labelledby={heading} onClose={() => {
      setOpen(false)
      opener.current?.focus({ preventScroll: true })
    }}>
      <header><h2 id={heading}>{title}</h2>
        <button type="button" className="icon-button" aria-label={`${title}を閉じる`} onClick={() => dialog.current?.close()}>
          <X size={18} aria-hidden />
        </button>
      </header>
      <div className="atlas-info-body">{data ? <DataInfo year={year} /> : <Usage />}</div>
    </dialog>}
  </>
}
