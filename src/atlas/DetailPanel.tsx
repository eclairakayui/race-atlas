import { useEffect, useRef } from 'react'
import { ArrowDownRight, ArrowUpRight, BookOpen, CalendarDays, ExternalLink, Layers, MapPin, Trophy, X } from 'lucide-react'
import overseasHistory from '@atlas/overseas.json'
import type { OverseasImportance } from '../domain/overseas-importance.ts'
import {
  cardGradeLabel, connectionStyles, countryLabel, currentMonth, dateLabel, displayTiming, editionGradeTone, editionStatus, fieldLabel, gradeLabel, historicRelation, hostLabels,
  meetingTiming, relatedRaces, roleLabels, surfaceOptions, venueLabel,
} from './graph-data.ts'
import type { Atlas, RelatedRace, TimelineRace } from './graph-data.ts'
import { localRegionName } from './local-stakes.ts'
import { ShareView } from './ShareView.tsx'

const sexNames = { female: '牝', male: '牡', gelding: 'せん' }
const entryScopes = { local: '地方所属馬', central: 'JRA所属馬', eligible: '出走資格を満たす馬' }

function sourceTitle(url: string): string {
  const source = new URL(url)
  if (source.pathname.endsWith('/racelist/index.html')) return 'NAR ダートグレード競走年間一覧'
  if (source.pathname.endsWith('/kouryu.pdf')) return 'JRA 地方競馬ダート主要競走一覧'
  if (source.pathname.includes('bangumi_ippan')) return 'JRA 競馬番組一般事項'
  if (source.pathname.includes('kakuchi')) return 'JRA 地方所属馬のGⅠステップ'
  if (source.pathname.includes('listed.pdf')) return 'JRA リステッド競走一覧'
  if (source.pathname.includes('jyusyo.html')) return 'JRA 重賞レース一覧'
  if (source.pathname.includes('jusyo_2')) return 'JRA 重賞競走一覧（格付別）'
  if (source.pathname.startsWith('/keiba/g1/')) return 'JRA GⅠへの道'
  const file = source.pathname.split('/').at(-1)
  return `${source.hostname.endsWith('.jra.go.jp') ? 'JRA' : source.hostname} ${file ?? '資料'}`
}

function Sources({ urls }: { urls: string[] }) {
  return urls.length ? (
    <ul className="source-links">
      {[...new Set(urls)].map(url => (
        <li key={url}><a href={url} target="_blank" rel="noreferrer">{sourceTitle(url)} <ExternalLink size={12} aria-hidden /></a></li>
      ))}
    </ul>
  ) : <p className="muted small">出典の登録なし</p>
}

const historyByRace = new Map(overseasHistory.groups.flatMap(group => group.raceId ? [[group.raceId, group] as const] : []))

function OverseasHistory({ item, importance }: { item: TimelineRace; importance: OverseasImportance }) {
  const history = historyByRace.get(item.id)
  const showIndividual = import.meta.env.MODE !== 'publication'
  const classification = importance.byRace.get(item.id)
  return (
    <section className="detail-section">
      <h3>日本調教馬の出走実績</h3>
      <p className="small">{item.race.overseas?.selectionReason}</p>
      {classification && <dl className="race-facts">
        <div><dt>海外競走の区分</dt><dd>{classification.major ? '主要海外競走' : 'その他の海外競走'}</dd></div>
        <div><dt>判定対象期間</dt><dd>{importance.period.first}〜{importance.period.last}年</dd></div>
        <div><dt>実出走を確認した年度</dt><dd>{classification.startYears.length}年度
          {classification.startYears.length > 0 && `（${classification.startYears.join('・')}年）`}</dd></div>
        <div><dt>判定理由</dt><dd>{classification.meetsHistory ? '出走実績基準を満たす'
          : classification.special ? '特別指定' : '確認済み実出走が3年度未満'}</dd></div>
        <div><dt>特別指定</dt><dd>{classification.special ?? 'なし'}</dd></div>
      </dl>}
      <p className="muted tiny">
        {importance.partialYears.length > 0 && `${importance.partialYears.join('・')}年は取得時点までの掲載分。 `}
        {importance.missingYears.length > 0 && `資料未取得の年度 ${importance.missingYears.join('・')}年。 `}
        地方所属馬は個別に確認した記録を含みます。
      </p>
      {showIndividual && history?.years ? (
        <>
          <p className="small">{history.startCount}走・{history.years.length}開催年・最終{history.lastYear}年</p>
          <details className="relation-detail">
            <summary>年度別の出走馬と出典</summary>
            {[...history.years].reverse().map(year => {
              const starts = history.starts.filter(start => start.year === year)
              return <div key={year} className="history-year">
                <h4>{year}年</h4>
                <p>{starts.map(start => `${start.horse}（${start.affiliation === 'local' ? '地方' : 'JRA'}）`).join('、')}</p>
                <Sources urls={starts.flatMap(start => start.sourceUrl ? [start.sourceUrl] : [])} />
              </div>
            })}
          </details>
        </>
      ) : <p className="muted small">{showIndividual ? '対象期間の出走記録は未登録です。' : '公開版には年度別の集計を掲載しています。'}</p>}
    </section>
  )
}

function RelatedRaces({ title, icon: Icon, entries, atlas, currentRoute, visible, onNavigate }: {
  title: string
  icon: typeof ArrowUpRight
  entries: RelatedRace[]
  atlas: Atlas
  currentRoute: string
  visible: ReadonlySet<string>
  onNavigate: (routeId: string, raceId: string, preferCurrent?: boolean) => void
}) {
  return (
    <section className="detail-section">
      <h3><Icon size={16} aria-hidden />{title}</h3>
      {!entries.length && <p className="muted small">関連情報が未登録です。</p>}
      <div className="related-races">
        {entries.map(({ id, race, edition, relations: edges }) => {
          const routeId = edges.find(edge => edge.routeId === currentRoute)?.routeId ?? edges[0].routeId
          return (
            <div className="related-race" key={id}>
              <button className="text-button" type="button" onClick={() => onNavigate(routeId, id, true)}>
                {race.shortName || race.name}<ArrowUpRight size={14} aria-hidden />
              </button>
              <p className="muted tiny">{cardGradeLabel(edition)} · {displayTiming(edition)}</p>
              {!visible.has(id) && <span className="muted tiny">現在の図では非表示</span>}
              {edges.map(edge => {
                const style = connectionStyles[edge.kind]
                return (
                  <details className="relation-detail" key={`${edge.routeId}:${edge.kind}`}>
                    <summary>
                      <span style={{ color: style.color }}>{style.label}</span>
                      {historicRelation(edge) && <span className="historic-badge">{edge.sourceYears?.join('・')}年資料</span>}
                    </summary>
                    <p>{edge.evidence}</p>
                    {edge.routeId !== currentRoute && <p className="muted">路線 {atlas.routes.find(route => route.id === edge.routeId)?.name}</p>}
                    {edge.entryConditions?.map(condition => (
                      <p key={condition.details}>
                        <b>{entryScopes[condition.scope]}
                          {condition.maxFinish && `・${condition.maxFinish}着以内`}
                          {condition.topEligible && `・上位${condition.topEligible}頭`}</b><br />{condition.details}
                      </p>
                    ))}
                    {edge.sourceYears?.length ? <p className="muted">資料対象年 {edge.sourceYears.join('・')}年</p> : null}
                    <Sources urls={edge.sourceUrls} />
                  </details>
                )
              })}
            </div>
          )
        })}
      </div>
    </section>
  )
}

interface DetailProps {
  item: TimelineRace
  atlas: Atlas
  currentRouteId: string
  visible: ReadonlySet<string>
  showReference: boolean
  importance: OverseasImportance
  onClose: () => void
  onNavigate: (routeId: string, raceId: string, preferCurrent?: boolean) => void
  mobile: boolean
  shareUrl: () => string
  focusOnOpen: boolean
}

export function DetailPanel({ item, atlas, currentRouteId, visible, showReference, importance, onClose, onNavigate, mobile, shareUrl,
  focusOnOpen }: DetailProps) {
  const { race, edition, id, membership } = item
  const dialog = useRef<HTMLDialogElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (mobile && !dialog.current?.open) dialog.current?.showModal()
  }, [mobile])
  useEffect(() => { if (content.current) content.current.scrollTop = 0 }, [id])
  useEffect(() => { if (focusOnOpen) heading.current?.focus({ preventScroll: true }) }, [focusOnOpen, id])
  useEffect(() => {
    if (mobile) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) onClose() }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [mobile, onClose])

  const memberships = atlas.routes.flatMap(other => {
    const match = other.memberships.find(entry => entry.year === edition.year && entry.raceId === id)
    return match ? [{ route: other, match }] : []
  })
  const related = relatedRaces(atlas, id, edition.year, showReference)
  const ageLabel = ({ min, max }: { min: number; max?: number }) =>
    max === min ? `${min}歳` : max === undefined ? `${min}歳以上` : `${min}〜${max}歳`
  const month = currentMonth(edition)
  const reference = edition.historicalReference
  const distanceOrigin = edition.distanceOrigin
  const overseas = race.organizer === 'overseas'
  const rows = [
    ['略称', race.shortName],
    ['格付け', fieldLabel(edition.grade, gradeLabel)],
    ['格付け審査', edition.gradeReview ? `${gradeLabel(edition.gradeReview.requestedGrade)} 申請・審査待ち` : '申請情報なし'],
    ['開催区分', hostLabels[race.organizer]],
    ['主催者', edition.organizerName ?? (race.organizer === 'jra' ? '日本中央競馬会' : '未確認')],
    ['開催日', item.date ? `${edition.year}年${dateLabel(item.date)}` : month ? `${month}月（日未確定）` : fieldLabel(edition.date)],
    ['競馬場', fieldLabel(edition.venue)],
    ['馬場', fieldLabel(edition.surface, value => surfaceOptions[value])],
    ['距離', fieldLabel(edition.distanceMeters, meters =>
      `${meters.toLocaleString('ja-JP')}m${distanceOrigin ? distanceOrigin.basis === 'converted' ? '（単位換算）' : '（公称）' : ''}`)],
    ['年齢条件', fieldLabel(edition.age, ageLabel)],
    ['性別条件', fieldLabel(edition.sexes, sexes => sexes.length === 3 ? '制限なし（牡・牝・せん）' : sexes.map(sex => sexNames[sex]).join('・'))],
    ['負担重量', fieldLabel(edition.weight)],
    ['出走資格', fieldLabel(edition.eligibility)],
  ]
  if (edition.meetingDates) rows.push(['開催期間', `${meetingTiming(edition.meetingDates)}${item.date ? '' : '（個別開催日未確定）'}`])
  if (overseas) {
    rows.unshift(['国・地域', countryLabel(race.country)], ['現地名', race.overseas?.localName ?? '未確認'])
    if (distanceOrigin) rows.push(['元の距離表記', distanceOrigin.label])
    const recognition = { international: '国際格付け', domestic: '現地の国内格付け', unconfirmed: '国際格付け未確認' }
    if (edition.gradeJurisdiction) rows.push(['格付け区分', recognition[edition.gradeJurisdiction]])
  }
  if (race.organizer === 'local') {
    const stakes = edition.localStakes
    rows.unshift(['開催地区', localRegionName(edition) ?? '未確定'])
    if (stakes) {
      rows.push(['地方重賞の区分', '地方独自重賞'])
      rows.push(['交流区分', stakes.exchange ?? '未確認'])
      rows.push(['1着本賞金', stakes.firstPrizeYen ? `${stakes.firstPrizeYen.toLocaleString('ja-JP')}円` : '未確認'])
      if (stakes.series?.length) rows.push(['公式シリーズ', stakes.series.join('・')])
    } else rows.push(['地方重賞の区分', 'ダートグレード競走'])
  }

  const panel = (
    <div ref={content} className="detail-content">
      <div className="detail-top">
        <span><BookOpen size={16} aria-hidden /> 競走詳細</span>
        <button type="button" className="icon-button" aria-label="競走詳細を閉じる" onClick={onClose}><X size={19} /></button>
      </div>
      <div className="detail-intro">
        <div className="detail-tags">
          <span className={`grade-tag grade-${editionGradeTone(edition)}`}>{cardGradeLabel(edition)}</span>
          {edition.gradeProvisional && <span className="card-status">格付け暫定</span>}
          {membership.classification?.role === 'target' && <span className="target-tag"><Trophy size={13} aria-hidden />目標競走</span>}
        </div>
        <h2 ref={heading} id="race-detail-title" tabIndex={-1}>{edition.officialName ?? race.name}</h2>
        {overseas && <p>{countryLabel(race.country)}・{race.overseas?.localName}</p>}
        <p><CalendarDays size={14} aria-hidden />{displayTiming(edition)} <span>·</span>
          <MapPin size={14} aria-hidden />{venueLabel(edition)}</p>
        <ShareView key={id} getUrl={shareUrl} race />
      </div>
      <RelatedRaces title="前走候補" icon={ArrowDownRight} entries={related.previous}
        atlas={atlas} currentRoute={currentRouteId} visible={visible} onNavigate={onNavigate} />
      <RelatedRaces title="次走候補" icon={ArrowUpRight} entries={related.next}
        atlas={atlas} currentRoute={currentRouteId} visible={visible} onNavigate={onNavigate} />
      {overseas && <OverseasHistory item={item} importance={importance} />}
      <section className="detail-section">
        <h3>開催情報 <span className={`publication-status ${editionStatus(edition) !== '開催条件確定' ? 'is-pending' : ''}`}>{editionStatus(edition)}</span></h3>
        <dl className="race-facts">
          {rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {edition.sourceUrls.length > 0 && <><h4>開催情報の出典</h4><Sources urls={edition.sourceUrls} /></>}
      </section>
      {reference && <section className="detail-section">
        <h3>{reference.year}年の公式開催情報（参考）</h3>
        <dl className="race-facts">
          {reference.date ? <div><dt>開催日</dt><dd>{dateLabel(reference.date)}</dd></div>
            : reference.month && <div><dt>開催月</dt><dd>{reference.month}月</dd></div>}
          {reference.organizerName && <div><dt>主催者</dt><dd>{reference.organizerName}</dd></div>}
          {reference.venue && <div><dt>競馬場</dt><dd>{reference.venue}</dd></div>}
          {reference.grade && <div><dt>格付け</dt><dd>{gradeLabel(reference.grade)}</dd></div>}
          {reference.surface && <div><dt>馬場</dt><dd>{surfaceOptions[reference.surface]}</dd></div>}
          {reference.distanceMeters && <div><dt>距離</dt><dd>{reference.distanceMeters.toLocaleString('ja-JP')}m</dd></div>}
          {reference.age && <div><dt>年齢条件</dt><dd>{ageLabel(reference.age)}</dd></div>}
          {reference.sexes && <div><dt>性別条件</dt><dd>{reference.sexes.map(sex => sexNames[sex]).join('・')}</dd></div>}
          {reference.eligibility && <div><dt>出走資格</dt><dd>{reference.eligibility}</dd></div>}
          {reference.exchange && <div><dt>交流区分</dt><dd>{reference.exchange}</dd></div>}
          {reference.weight && <div><dt>負担重量</dt><dd>{reference.weight}</dd></div>}
          {reference.firstPrizeYen && <div><dt>1着本賞金</dt><dd>{reference.firstPrizeYen.toLocaleString('ja-JP')}円</dd></div>}
          {reference.series?.length ? <div><dt>公式シリーズ</dt><dd>{reference.series.join('・')}</dd></div> : null}
        </dl>
        {reference.note && <p className="muted tiny">{reference.note}</p>}
        <Sources urls={reference.sourceUrls} />
      </section>}
      <section className="detail-section">
        <h3><Layers size={16} aria-hidden />Race Atlas の路線分類</h3>
        {membership.classification && (
          <div className="classification-note">
            <b>{roleLabels[membership.classification.role]}</b>
            {membership.classification.status === 'provisional' && (
              <span className="card-status">{membership.classification.sourceYear}年資料による暫定所属</span>
            )}
            <p>{membership.classification.reason}</p>
            <Sources urls={membership.classification.sourceUrls} />
          </div>
        )}
        <ul className="route-links">
          {memberships.map(({ route: other, match }) => (
            <li key={other.id}>
              <button type="button" className="text-button" disabled={other.id === currentRouteId}
                onClick={() => onNavigate(other.id, id)}>
                <span>{other.name}</span>
                {match.classification?.standing === 'primary' && <small>主所属</small>}
                {other.id !== currentRouteId && <ArrowUpRight size={14} aria-hidden />}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
  return mobile ? (
    <dialog ref={dialog} className="detail-sheet" aria-labelledby="race-detail-title" onClose={onClose}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      {panel}
    </dialog>
  ) : <aside className="detail-panel panel" aria-labelledby="race-detail-title">{panel}</aside>
}
