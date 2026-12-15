import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ArrowDownRight, ArrowUpRight, CalendarDays, Download, Rows3, Trophy, X } from 'lucide-react'
import { buildMatrix } from './matrix-data.ts'
import {
  cardGradeLabel, connectionStyles, countryBadge, countryLabel, displayDistance, displayTiming, editionGradeTone, femaleOnly, historicRelation,
  known, referenceOnly, relatedRaces, venueLabel,
} from './graph-data.ts'
import type { Atlas, RelatedRace, TimelineRace } from './graph-data.ts'
import { CardStatusIcons, cardStatuses } from './race-status.tsx'
import { localRegionName } from './local-stakes.ts'

interface MatrixProps {
  atlas: Atlas
  items: TimelineRace[]
  allItems: TimelineRace[]
  showReference: boolean
  hiddenByScope: number
  hiddenLocal: number
  jump: boolean
  viewName: string
  year: number
  exportFilters: string
  temporaryRaceId?: string
  selected?: string
  focusRequest?: { id: string }
  onSelect: (id: string) => void
  onNavigate: (routeId: string, raceId: string) => void
}

interface Preview {
  id: string
  anchor: HTMLButtonElement
}

function RelatedPreview({ group, title, onNavigate }: {
  group: RelatedRace[]; title: string; onNavigate: MatrixProps['onNavigate']
}) {
  return (
    <section className="preview-group">
      <h4>{title}<small>{group.length}件</small></h4>
      {!group.length && <p className="preview-empty">関連情報が未登録です。</p>}
      {group.map(({ id, race, edition, relations }) => (
        <button className="preview-race" key={id} type="button" onClick={() => onNavigate(relations[0].routeId, id)}>
          <span className="preview-race-title">
            <span className={`grade-tag grade-${editionGradeTone(edition)}`}>{cardGradeLabel(edition)}</span>
            <strong>{race.shortName || race.name}</strong>
            {race.organizer === 'local' && <small className="local-flag">地方</small>}
            {race.organizer === 'overseas' && <small className="local-flag" title={countryLabel(race.country)}>{countryBadge(race.country)}</small>}
            <ArrowUpRight size={14} aria-hidden />
          </span>
          <span className="preview-race-timing">{displayTiming(edition)}</span>
          <span className="preview-relations">{[...new Set(relations.map(edge => {
            const history = historicRelation(edge) ? `（${edge.sourceYears?.join('・')}年資料）` : ''
            return `${connectionStyles[edge.kind].label}${history}`
          }))].join('・')}</span>
        </button>
      ))}
    </section>
  )
}

function PreviewPanel({ popup, preview, item, related, cancelClose, scheduleClose, dismiss, onNavigate }: {
  popup: RefObject<HTMLElement | null>
  preview: Preview
  item: TimelineRace
  related: ReturnType<typeof relatedRaces>
  cancelClose: () => void
  scheduleClose: () => void
  dismiss: () => void
  onNavigate: MatrixProps['onNavigate']
}) {
  const [position, setPosition] = useState({ left: 0, top: 0 })
  useLayoutEffect(() => {
    function place() {
      const anchor = preview.anchor.getBoundingClientRect()
      const element = popup.current
      if (!element) return
      const width = element.offsetWidth
      const height = element.offsetHeight
      const gap = 7
      const margin = 10
      const hasSpaceRight = window.innerWidth - anchor.right >= width + gap + margin
      const left = hasSpaceRight ? anchor.right + gap : anchor.left - width - gap
      setPosition({
        left: Math.max(margin, Math.min(window.innerWidth - width - margin, left)),
        top: Math.max(margin, Math.min(window.innerHeight - height - margin, anchor.top)),
      })
    }
    place()
    window.addEventListener('resize', place)
    function onScroll(event: Event) {
      if (!(event.target instanceof Node) || !popup.current?.contains(event.target)) dismiss()
    }
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [dismiss, popup, preview.anchor])
  return createPortal(
    <aside className="race-preview" id="race-preview" ref={popup} aria-label={`${item.race.shortName}の関連競走`}
      style={position} onPointerEnter={cancelClose} onPointerLeave={scheduleClose}
      onFocusCapture={cancelClose} onBlurCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) scheduleClose()
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        preview.anchor.focus({ preventScroll: true })
        dismiss()
      }}>
      <div className="preview-heading">
        <div><span>関連競走</span><h3>{item.race.shortName || item.race.name}</h3></div>
        <button className="icon-button preview-close" type="button" aria-label="関連競走を閉じる" onClick={() => {
          preview.anchor.focus({ preventScroll: true })
          dismiss()
        }}><X size={16} aria-hidden /></button>
      </div>
      <RelatedPreview group={related.previous} title="前走候補" onNavigate={onNavigate} />
      <RelatedPreview group={related.next} title="次走候補" onNavigate={onNavigate} />
    </aside>, document.body,
  )
}

export function Matrix({ atlas, items, allItems, showReference, hiddenByScope, hiddenLocal, jump, viewName, year, exportFilters, temporaryRaceId,
  selected, focusRequest, onSelect, onNavigate }: MatrixProps) {
  const viewport = useRef<HTMLDivElement>(null)
  const popup = useRef<HTMLElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [preview, setPreview] = useState<Preview>()
  const [saving, setSaving] = useState(false)
  const [exportMessage, setExportMessage] = useState('')
  const layout = useMemo(() => buildMatrix(items, allItems, jump), [items, allItems, jump])
  const previewItem = items.find(item => item.id === preview?.id)
  const relatedTo = previewItem ?? items.find(item => item.id === selected)
  const related = useMemo(() => relatedTo ? relatedRaces(atlas, relatedTo.id, relatedTo.edition.year, showReference) : undefined,
    [atlas, relatedTo, showReference])
  const previousIds = new Set(related?.previous.map(item => item.id))
  const nextIds = new Set(related?.next.map(item => item.id))

  function cancelClose() { clearTimeout(timer.current) }
  function dismiss() {
    cancelClose()
    setPreview(undefined)
  }
  function scheduleClose() {
    cancelClose()
    timer.current = setTimeout(() => setPreview(undefined), 170)
  }
  function inspect(id: string, anchor: HTMLButtonElement, delay: number) {
    cancelClose()
    if (preview?.id === id) return
    if (delay) timer.current = setTimeout(() => setPreview({ id, anchor }), delay)
    else setPreview({ id, anchor })
  }
  function keyboardPreview(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (event.key === 'Escape') {
      dismiss()
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      inspect(id, event.currentTarget, 0)
      requestAnimationFrame(() => {
        const target = popup.current?.querySelector<HTMLElement>('.preview-race')
          ?? popup.current?.querySelector<HTMLElement>('.preview-close')
        target?.focus({ preventScroll: true })
      })
    }
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    if (!focusRequest) return
    const target = viewport.current?.querySelector<HTMLElement>(`[data-race-id="${CSS.escape(focusRequest.id)}"]`)
    target?.scrollIntoView({ block: 'center', inline: 'center' })
  }, [focusRequest])

  async function exportPng() {
    if (!viewport.current) return
    const content = viewport.current
    setSaving(true)
    setExportMessage('')
    try {
      const { saveMatrixPng } = await import('./matrix-png.ts')
      const { reduced } = await saveMatrixPng(content, viewName, year, items.length,
        temporaryRaceId ? `${exportFilters} ／ 選択した競走を一時表示` : exportFilters)
      if (reduced) setExportMessage('図全体を縮小してPNGを保存しました。')
    } catch {
      setExportMessage('PNGを作成できませんでした。表示する競走を絞るか、別のブラウザーでお試しください。')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="matrix-panel panel" aria-label="距離別の競走マトリクス">
      <header className="matrix-heading">
        <span className="matrix-heading-icon"><Rows3 size={18} aria-hidden /></span>
        <div><h2>距離別マトリクス</h2><p>{items.length}競走{items.length !== allItems.length && ` ・ ${allItems.length - items.length}件非表示`}</p>
          {(hiddenByScope > 0 || hiddenLocal > 0) && <p role="status">表示範囲で{[
            hiddenByScope > 0 && `海外${hiddenByScope}競走`,
            hiddenLocal > 0 && `地方${hiddenLocal}競走`,
          ].filter(Boolean).join('・')}を非表示</p>}
          {temporaryRaceId && <p role="status">選択した競走を一時表示中</p>}
          {exportMessage && <p role="status">{exportMessage}</p>}</div>
        <div className="matrix-actions">
          {items.length > 0 && <button type="button" className="quiet-button" disabled={saving} onClick={() => { void exportPng() }}>
            <Download size={14} aria-hidden />{saving ? 'PNG作成中' : 'PNG保存'}
          </button>}
          {layout.columns.some(column => column.id === 'unknown') && layout.columns.length > 1 && (
            <button type="button" className="quiet-button" onClick={() => {
            const header = viewport.current?.querySelector<HTMLElement>('[data-column-heading="unknown"]')
            if (header && viewport.current) viewport.current.scrollLeft = header.offsetLeft
            }}>距離未確定列へ <ArrowUpRight size={13} aria-hidden /></button>
          )}
        </div>
      </header>
      {!items.length ? (
        <div className="empty-matrix">
          <CalendarDays size={29} aria-hidden />
          <h3>{allItems.length || hiddenByScope || hiddenLocal ? '表示条件に一致する競走がありません' : 'この区分には該当競走がありません'}</h3>
        </div>
      ) : (
        <div className="matrix-viewport" ref={viewport} tabIndex={0} aria-label="開催月と距離をスクロール">
          <div className="matrix-grid" role="table" aria-label="開催月 × 距離"
            style={{ '--columns': layout.columns.length } as CSSProperties}>
            <div className="matrix-row matrix-columns" role="row">
              <div className="matrix-corner" role="columnheader">開催月</div>
              {layout.columns.map(column => (
                <div className="distance-heading" role="columnheader" data-column-heading={column.id} key={column.id}>
                  <strong>{column.name}</strong><small>{column.range}</small>
                </div>
              ))}
            </div>
            {layout.months.map(month => {
              const count = layout.counts.get(month) ?? 0
              return (
                <div className={`matrix-row ${count === 0 ? 'empty-month' : ''} ${month === 13 ? 'pending-month' : ''}`}
                  role="row" data-month={month === 13 ? 'pending' : month} key={month}>
                  <div className="month-heading" role="rowheader">
                    {month === 13 ? <strong className="pending-label">時期<br />未確定</strong> :
                      <strong><span>{String(month).padStart(2, '0')}</span><small>月</small></strong>}
                    <span className="month-total">{count}件</span>
                  </div>
                  {layout.columns.map(column => (
                    <div className="matrix-cell" role="cell" data-distance-column={column.id} key={column.id}>
                      {(layout.cells.get(`${month}:${column.id}`) ?? []).map(item => {
                        const { race, edition } = item
                        const reference = edition.historicalReference
                        const currentGrade = known(edition.grade)
                        const referenceGrade = !currentGrade && reference?.grade
                        const gradeText = cardGradeLabel(edition)
                        const timing = displayTiming(edition)
                        const meetingOnly = edition.meetingDates && !item.date
                        const states = cardStatuses(edition)
                        const referenceRace = referenceOnly(edition)
                        const provisional = item.membership.classification?.status === 'provisional'
                        const target = item.membership.classification?.role === 'target'
                        const female = femaleOnly(edition.sexes, reference)
                        const previous = previousIds.has(item.id)
                        const next = nextIds.has(item.id)
                        return (
                          <Fragment key={item.id}>
                            <button type="button" className={`race-card grade-${editionGradeTone(edition)} ${race.organizer === 'overseas' ? 'race-card-overseas' : ''}
                              ${target ? 'is-target' : ''} ${selected === item.id || previewItem?.id === item.id ? 'is-active' : ''}
                              ${previous ? 'is-previous' : ''} ${next ? 'is-next' : ''}`}
                              data-race-id={item.id} data-related={previous && next ? 'both' : previous ? 'previous' : next ? 'next' : undefined}
                              aria-label={`${edition.officialName ?? race.name}、${referenceGrade ? '参考格付け ' : ''}${gradeText}、${meetingOnly ? `開催期間 ${timing}、個別開催日未確定` : timing}${race.organizer === 'local' ? '、地方開催' : ''}${race.organizer === 'overseas' ? `、${countryLabel(race.country)}` : ''}${states.map(state => `、${state.label}`).join('')}${female ? '、牝馬限定' : ''}${target ? '、目標競走' : ''}`}
                              aria-describedby={previewItem?.id === item.id ? 'race-preview' : undefined}
                              aria-keyshortcuts="ArrowDown" aria-pressed={selected === item.id}
                              onPointerEnter={event => { if (event.pointerType === 'mouse') inspect(item.id, event.currentTarget, 130) }}
                              onPointerLeave={scheduleClose}
                              onFocus={event => { if (event.currentTarget.matches(':focus-visible')) inspect(item.id, event.currentTarget, 0) }}
                              onBlur={scheduleClose} onKeyDown={event => keyboardPreview(event, item.id)}
                              onClick={() => { dismiss(); onSelect(item.id) }}>
                              <span className="race-card-top">
                                <span className="grade-tag" title={referenceGrade ? `${reference.year}年の格付け` : undefined}>{gradeText}</span>
                                <span title={meetingOnly ? '開催期間（個別開催日未確定）' : undefined}>{timing}</span>
                                {target && <Trophy size={13} className="card-trophy" aria-label="目標競走" />}
                                {race.organizer === 'local' && <small className="local-flag" title={localRegionName(edition)}>地方</small>}
                                {race.organizer === 'overseas' && <small className="country-flag" title={countryLabel(race.country)}>{countryBadge(race.country)}</small>}
                              </span>
                              <strong className="race-card-name">{race.shortName || edition.officialName || race.name}</strong>
                              <span className="race-card-meta">{venueLabel(edition)} <span>·</span> {displayDistance(edition)}</span>
                              {(female || (provisional && !referenceRace) || states.length > 0 || previous || next) &&
                                <span className="race-card-flags">
                                  {female && <small className="female-flag">{known(edition.sexes) ? '牝馬限定' : '(牝馬限定)'}</small>}
                                  {provisional && !referenceRace && <small className="card-status">暫定所属</small>}
                                  {states.length > 0 && <CardStatusIcons states={states} />}
                                  {(previous || next) && <small className="relation-flag">
                                    {previous && <ArrowUpRight size={10} aria-hidden />}
                                    {next && <ArrowDownRight size={10} aria-hidden />}
                                    {previous && next ? '前走・次走' : previous ? '前走候補' : '次走候補'}
                                  </small>}
                                </span>}
                            </button>
                          </Fragment>
                        )
                      })}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      )}
      {preview && previewItem && related && <PreviewPanel popup={popup} preview={preview} item={previewItem} related={related}
        cancelClose={cancelClose} scheduleClose={scheduleClose} dismiss={dismiss}
        onNavigate={(routeId, raceId) => { dismiss(); onNavigate(routeId, raceId) }} />}
    </section>
  )
}
