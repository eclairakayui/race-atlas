import { useCallback, useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronDown, Layers2, ListFilter, Route as RouteIcon } from 'lucide-react'
import type { Catalog } from '../domain/catalog.ts'
import { classifyOverseas } from '../domain/overseas-importance.ts'
import { countryLabel, createAtlas, editionGradeGroup, gradeGroups, hostFilters, referenceOnly, routeRaces, visibleRaces } from './graph-data.ts'
import type { GradeGroup, HostFilter } from './graph-data.ts'
import { categories, categoryForRoute, categoryRaces } from './matrix-data.ts'
import { DetailPanel } from './DetailPanel.tsx'
import { Matrix } from './Matrix.tsx'
import { StatusLegend } from './race-status.tsx'
import { includesLocalRace, isLocalTheme, localRegions } from './local-stakes.ts'
import { RaceSearch } from './RaceSearch.tsx'
import { ShareView } from './ShareView.tsx'
import { AtlasInfo } from './AtlasInfo.tsx'
import type { SearchRace } from './race-search.ts'
import { allRegions, clearViewParams, defaultFilters, describeFilters, preferredRaceView, readView, routeForRace, shareView, storageKey } from './view-settings.ts'
import type { ViewSettings } from './view-settings.ts'

const themeGroups = [
  ['中央競馬', (id: string) => !/^theme-(dg|local|os)-/.test(id)],
  ['ダートグレード', (id: string) => id.startsWith('theme-dg-')],
  ['地方重賞', isLocalTheme],
  ['海外遠征', (id: string) => id.startsWith('theme-os-')],
] as const

function useNarrowScreen() {
  const mobileScreen = '(max-width: 760px), (pointer: coarse) and (max-height: 500px)'
  const [narrow, setNarrow] = useState(() => window.matchMedia(mobileScreen).matches)
  useEffect(() => {
    const query = window.matchMedia(mobileScreen)
    const change = () => setNarrow(query.matches)
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [mobileScreen])
  return narrow
}

export function App({ catalog }: { catalog: Catalog }) {
  const atlas = useMemo(() => createAtlas(catalog), [catalog])
  const [initial] = useState(() => {
    let stored: string | null = null
    try { stored = window.localStorage.getItem(storageKey) } catch { /* Storage may be blocked. */ }
    return readView(atlas, stored, new URL(window.location.href))
  })
  const [view, setView] = useState(initial.view)
  const { kind, categoryId, themeId, year, host, country, overseasScope, showLocalStakes, showReference, showProvisional } = view
  const grades = useMemo(() => new Set(view.grades), [view.grades])
  const districts = useMemo(() => new Set(view.districts), [view.districts])
  const themes = useMemo(() => atlas.routes.filter(route => route.kind === 'thematic'), [atlas])
  const [selected, setSelected] = useState(initial.raceId)
  const [reveal, setReveal] = useState(initial.raceId)
  const [detailRoute, setDetailRoute] = useState<string>()
  const [focusRequest, setFocusRequest] = useState(initial.raceId ? { id: initial.raceId } : undefined)
  const mobile = useNarrowScreen()

  function updateView(patch: Partial<ViewSettings>) {
    setView(current => ({ ...current, ...patch }))
  }

  useEffect(() => {
    if (view === initial.view) return
    try { window.localStorage.setItem(storageKey, JSON.stringify({ version: 1, ...view })) } catch { /* Keep the current view. */ }
  }, [initial.view, view])

  useEffect(() => {
    if (view === initial.view && selected === initial.raceId) return
    const current = new URL(window.location.href)
    if (view !== initial.view) {
      const target = clearViewParams(current)
      if (target.href !== current.href) window.history.replaceState(null, '', target)
    } else if (current.searchParams.has('race')) {
      if (selected) current.searchParams.set('race', selected)
      else current.searchParams.delete('race')
      if (!current.searchParams.has('category') && !current.searchParams.has('theme')) {
        current.searchParams.set(view.kind === 'basic' ? 'category' : 'theme', view.kind === 'basic' ? view.categoryId : view.themeId)
      }
      window.history.replaceState(null, '', current)
    }
  }, [initial, selected, view])

  const category = categories.find(item => item.id === categoryId) ?? categories[0]
  const theme = kind === 'thematic' ? themes.find(item => item.id === themeId) : undefined
  const localTheme = theme !== undefined && isLocalTheme(theme.id)
  const name = theme?.name ?? category.name
  const viewKey = `${kind}:${theme?.id ?? category.id}:${year}`
  const all = useMemo(() => theme ? routeRaces(atlas, theme, year) : categoryRaces(atlas, category, year),
    [atlas, category, theme, year])
  const countries = useMemo(() => [...new Set([...atlas.races.values()]
    .filter(race => race.organizer === 'overseas' && atlas.editions.has(`${year}:${race.id}`)).map(race => race.country))]
    .sort((a, b) => countryLabel(a).localeCompare(countryLabel(b), 'ja')), [atlas, year])
  const importance = useMemo(() => classifyOverseas(catalog, year), [catalog, year])
  const majorCount = [...importance.byRace.values()].filter(entry => entry.major).length
  const referenceItems = useMemo(() => showReference ? all : all.filter(item => !referenceOnly(item.edition)), [all, showReference])
  const includedByScope = (item: typeof all[number]) => overseasScope === 'all' || item.race.organizer !== 'overseas' ||
    importance.byRace.get(item.id)?.major === true
  const includedByLocal = (item: typeof all[number]) => includesLocalRace(item, showLocalStakes || localTheme, districts)
  const scopedItems = referenceItems.filter(item => includedByScope(item) && includedByLocal(item))
  const filtered = visibleRaces(referenceItems, grades, showProvisional, host, country)
  const overseasFiltered = filtered.filter(includedByScope)
  const filteredItems = overseasFiltered.filter(includedByLocal)
  const revealedItem = reveal === selected ? all.find(item => item.id === reveal) : undefined
  const temporaryItem = revealedItem && !filteredItems.some(item => item.id === revealedItem.id) ? revealedItem : undefined
  const items = temporaryItem ? [...filteredItems, temporaryItem] : filteredItems
  const viewItems = temporaryItem && !scopedItems.some(item => item.id === temporaryItem.id)
    ? [...scopedItems, temporaryItem] : scopedItems
  const hiddenByScope = filtered.filter(item => item !== temporaryItem && !includedByScope(item)).length
  const hiddenLocal = overseasFiltered.filter(item => item !== temporaryItem && !includedByLocal(item)).length
  const ids = useMemo(() => new Set(items.map(item => item.id)), [items])
  const referenceCount = all.filter(item => referenceOnly(item.edition)).length
  const targetCount = viewItems.filter(item => item.membership.classification?.role === 'target').length
  const provisionalCount = viewItems.filter(item => item.membership.classification?.status === 'provisional').length
  const selectedItem = all.find(item => item.id === selected)
  const fallbackRoute = reveal && selected === reveal && !selectedItem ? routeForRace(atlas, reveal, year) : undefined
  const linkedRoute = detailRoute ? atlas.routes.find(route => route.id === detailRoute) : undefined
  const contextRoute = linkedRoute ?? fallbackRoute
  const detailItem = contextRoute
    ? routeRaces(atlas, contextRoute, year).find(item => item.id === selected) ?? selectedItem : selectedItem
  const series = theme?.seriesStatus?.find(entry => entry.year === year)

  const closeDetail = useCallback(() => {
    setSelected(undefined)
    setDetailRoute(undefined)
    setReveal(undefined)
    setFocusRequest(undefined)
  }, [])

  function resetSelection() {
    closeDetail()
  }

  function openFromSearch({ race, edition }: SearchRace) {
    setView(current => preferredRaceView(atlas, current, race.id, edition.year))
    setDetailRoute(undefined)
    setSelected(race.id)
    setReveal(race.id)
    setFocusRequest({ id: race.id })
  }

  const currentShareUrl = () => shareView(new URL(window.location.href), view, selected)

  function navigateTo(routeId: string, raceId: string, preferCurrent = false) {
    const edition = atlas.editions.get(`${year}:${raceId}`)
    if (!edition || (!showReference && referenceOnly(edition))) return
    const hasMember = (route: typeof atlas.routes[number]) =>
      route.memberships.some(member => member.raceId === raceId && member.year === year)
    if (!preferCurrent || !all.some(item => item.id === raceId)) {
      const route = atlas.routes.find(item => item.id === routeId && hasMember(item)) ?? atlas.routes.find(hasMember)
      if (!route) return
      if (route.kind === 'thematic') {
        updateView({ kind: 'thematic', themeId: route.id })
      } else {
        const nextCategory = categoryForRoute(route, edition)
        if (!nextCategory) return
        updateView({ kind: 'basic', categoryId: nextCategory.id })
      }
      setDetailRoute(route.id)
    } else {
      setDetailRoute(undefined)
    }
    const target = atlas.races.get(raceId)
    updateView({
      grades: [...new Set([...view.grades, editionGradeGroup(edition)])], showProvisional: true,
      host: host !== 'all' && target?.organizer !== host ? 'all' : host,
      country: host === 'overseas' && country !== target?.country ? '' : country,
    })
    setSelected(raceId)
    setReveal(undefined)
    setFocusRequest({ id: raceId })
  }

  function toggleGrade(value: GradeGroup) {
    updateView({ grades: grades.has(value) ? view.grades.filter(grade => grade !== value) : [...view.grades, value] })
  }

  return (
    <>
      <header className="site-header">
        <div className="header-inner">
          <div className="brand"><span className="brand-mark"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width="29" height="29" /></span>
            <span>Race <i>Atlas</i></span></div>
          <span className="header-divider" />
          <span className="header-section">競走路線図</span>
          <div className="header-year">
            <CalendarDays size={16} aria-hidden />
            <label htmlFor="season-year">開催年度</label>
            <div className="select-shell">
              <select id="season-year" value={year} onChange={event => {
                updateView({ year: Number(event.target.value), country: '' })
                resetSelection()
              }}>
                {atlas.years.map(value => <option value={value} key={value}>{value}年</option>)}
              </select><ChevronDown size={15} aria-hidden />
            </div>
          </div>
          <AtlasInfo year={year} />
        </div>
      </header>
      <main className="atlas-page">
        <div className="breadcrumbs"><RouteIcon size={15} aria-hidden /> 競走路線図 <span aria-hidden>/</span>
          {kind === 'basic' ? '基本路線' : 'テーマ別路線'}</div>
        <div className="atlas-tools">
          <RaceSearch atlas={atlas} year={year} onOpen={openFromSearch} />
          <ShareView getUrl={currentShareUrl} />
        </div>
        <div className="route-overview">
          <div className="route-title"><h1>{name}</h1>{theme && <p>{theme.description}</p>}</div>
          <dl className="overview-counts" aria-label="路線の概要">
            <div><dd>{viewItems.length}<small>件</small></dd><dt>所属競走</dt></div>
            <div><dd>{targetCount}<small>件</small></dd><dt>目標競走</dt></div>
            <div><dd>{provisionalCount}<small>件</small></dd><dt>暫定所属</dt></div>
          </dl>
        </div>
        {series && series.status !== 'confirmed' && <p className="series-notice">{series.reason}
          {series.sourceUrls[0] && <a href={series.sourceUrls[0]} target="_blank" rel="noreferrer">公式資料</a>}</p>}
        {importance.missingOverrides.length > 0 && <p className="series-notice" role="status">
          特別指定の未収録競走 {importance.missingOverrides.join('、')}
        </p>}
        <div className="atlas-workspace">
          <aside className="left-rail" aria-label="路線と表示条件">
            <section className="panel sidebar-panel route-picker">
              <h2 className="panel-title"><Layers2 size={17} aria-hidden />路線を選ぶ</h2>
              <div className="kind-switch" role="group" aria-label="路線種別">
                {([['basic', '基本路線'], ['thematic', 'テーマ別']] as const).map(([value, label]) => (
                  <button key={value} type="button" aria-pressed={kind === value} onClick={() => {
                    if (kind !== value) { updateView({ kind: value }); resetSelection() }
                  }}>{label}</button>
                ))}
              </div>
              <label className="select-label" htmlFor="route-select">{kind === 'basic' ? '閲覧カテゴリー' : 'テーマ別路線'}</label>
              <span className="select-shell"><select id="route-select" value={kind === 'basic' ? categoryId : themeId}
                onChange={event => {
                  updateView(kind === 'basic' ? { categoryId: event.target.value } : { themeId: event.target.value })
                  resetSelection()
                }}>
                {kind === 'basic' ? categories.map(option => <option key={option.id} value={option.id}>{option.name}</option>)
                  : themeGroups.map(([label, matches]) => {
                    const group = themes.filter(option => matches(option.id))
                    return group.length > 0 && <optgroup key={label} label={label}>
                      {group.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                    </optgroup>
                  })}
              </select><ChevronDown size={15} aria-hidden /></span>
            </section>
            <details className="panel filters-panel" open={!mobile}>
              <summary className="panel-title"><ListFilter size={17} aria-hidden />表示フィルター <ChevronDown size={14} className="collapse-icon" aria-hidden /></summary>
              <div className="filters-content">
                <div className="filter-heading"><h3>格付け</h3><button type="button" className="reset-button" onClick={() => {
                  updateView(defaultFilters())
                }}>リセット</button></div>
                <div className="grade-options">
                  {gradeGroups.map(([key, label]) => (
                    <label key={key} className="filter-option">
                      <input type="checkbox" checked={grades.has(key)} onChange={() => toggleGrade(key)} />
                      <span aria-hidden className={`grade-dot grade-${key}`} /><span>{label}</span>
                    </label>
                  ))}
                </div>
                <label className="select-label" htmlFor="host-filter">開催区分</label>
                <span className="select-shell"><select id="host-filter" value={host}
                  onChange={event => updateView({ host: event.target.value as HostFilter })}>
                  {hostFilters.map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                </select><ChevronDown size={15} aria-hidden /></span>
                {host === 'overseas' && (
                  <>
                    <label className="select-label" htmlFor="country-filter">国・地域</label>
                    <span className="select-shell"><select id="country-filter" value={country}
                      onChange={event => updateView({ country: event.target.value })}>
                      <option value="">すべての国・地域</option>
                      {countries.map(code => <option value={code} key={code}>{countryLabel(code)}</option>)}
                    </select><ChevronDown size={15} aria-hidden /></span>
                  </>
                )}
                <label className="select-label" htmlFor="overseas-scope">海外競走の表示範囲</label>
                <span className="select-shell"><select id="overseas-scope" value={overseasScope}
                  onChange={event => updateView({ overseasScope: event.target.value === 'all' ? 'all' : 'major' })} aria-describedby="overseas-counts">
                  <option value="major">主要海外競走のみ</option>
                  <option value="all">全海外競走</option>
                </select><ChevronDown size={15} aria-hidden /></span>
                <p className="overseas-counts" id="overseas-counts">年度全体　主要{majorCount}件 / 全{importance.byRace.size}件</p>
                {(host === 'all' || host === 'local') && <>
                  {localTheme ? <p className="local-theme-note">このテーマでは地方独自重賞を表示</p>
                    : <label className="filter-option"><input type="checkbox" checked={showLocalStakes}
                      onChange={event => updateView({ showLocalStakes: event.target.checked })} />地方独自重賞を含める</label>}
                  <details className="district-filter" open={host === 'local' ? true : undefined}>
                    <summary>開催地区 {districts.size}/{localRegions.length}</summary>
                    <div className="district-actions">
                      <button type="button" className="reset-button" onClick={() => updateView({ districts: [...allRegions] })}>全選択</button>
                      <button type="button" className="reset-button" onClick={() => updateView({ districts: [] })}>全解除</button>
                    </div>
                    <div className="district-options" role="group" aria-label="地方競馬の開催地区">
                      {localRegions.map(([id, name]) => <label key={id} className="filter-option">
                        <input type="checkbox" checked={districts.has(id)} onChange={event => updateView({
                          districts: event.target.checked ? [...view.districts, id] : view.districts.filter(district => district !== id),
                        })} />{name}
                      </label>)}
                    </div>
                  </details>
                </>}
                <div className="membership-options">
                  <label className="filter-option"><input type="checkbox" checked={showProvisional}
                    onChange={event => updateView({ showProvisional: event.target.checked })} />暫定所属を含む</label>
                  <label className="filter-option"><input type="checkbox" checked={showReference}
                    onChange={event => { updateView({ showReference: event.target.checked }); if (selectedItem && referenceOnly(selectedItem.edition)) resetSelection() }} />
                    <span>過年度実績による参考競走を表示</span></label>
                  {referenceCount > 0 && <p className="reference-count">この路線の参考競走 {referenceCount}件</p>}
                </div>
                <StatusLegend />
              </div>
            </details>
          </aside>
          <Matrix key={viewKey} atlas={atlas} items={items} allItems={viewItems} showReference={showReference} hiddenByScope={hiddenByScope} hiddenLocal={hiddenLocal}
            viewName={name} year={year} exportFilters={describeFilters(view, localTheme)} temporaryRaceId={temporaryItem?.id}
            jump={kind === 'basic' && category.surface === 'jump'}
            selected={selected} focusRequest={focusRequest} onSelect={id => { setDetailRoute(undefined); if (id !== reveal) setReveal(undefined); setSelected(id) }}
            onNavigate={(routeId, raceId) => navigateTo(routeId, raceId, true)} />
          {detailItem && <DetailPanel item={detailItem} atlas={atlas} currentRouteId={detailItem.routeId}
            visible={ids} showReference={showReference} importance={importance} onClose={closeDetail} mobile={mobile}
            onNavigate={navigateTo} shareUrl={currentShareUrl} focusOnOpen={selected === reveal} />}
        </div>
        <footer className="site-footer"><AtlasInfo year={year} data /></footer>
      </main>
    </>
  )
}
