import type { LocalRegion } from '../domain/catalog.ts'
import { countryLabel, gradeGroups, hostFilters, hostLabels } from './graph-data.ts'
import type { Atlas, GradeGroup, HostFilter, RouteKind } from './graph-data.ts'
import { localRegions } from './local-stakes.ts'
import { categories, categoryForRoute, categoryRaces } from './matrix-data.ts'

export const storageKey = 'race-atlas:view:v1'
export const allGrades = gradeGroups.map(([id]) => id)
export const allRegions = localRegions.map(([id]) => id)
const hosts: readonly HostFilter[] = hostFilters.map(([id]) => id)
const categoryIds = categories.map(category => category.id)

export interface ViewSettings {
  year: number
  kind: RouteKind
  categoryId: string
  themeId: string
  host: HostFilter
  country: string
  grades: GradeGroup[]
  districts: LocalRegion[]
  overseasScope: 'major' | 'all'
  showLocalStakes: boolean
  showReference: boolean
  showProvisional: boolean
}

export function defaultFilters() {
  return {
    host: 'all', country: '', grades: allGrades.filter(grade => grade !== 'op' && grade !== 'listed'), districts: [...allRegions],
    overseasScope: 'major', showLocalStakes: false, showReference: true, showProvisional: true,
  } satisfies Pick<ViewSettings, 'host' | 'country' | 'grades' | 'districts' | 'overseasScope' | 'showLocalStakes' | 'showReference' | 'showProvisional'>
}

function initialSettings(atlas: Atlas): ViewSettings {
  return {
    year: atlas.years[0], kind: 'basic', categoryId: 'adult-turf',
    themeId: atlas.routes.find(route => route.kind === 'thematic')?.id ?? '', ...defaultFilters(),
  }
}

function isOneOf<T>(value: unknown, allowed: readonly T[]): value is T {
  return allowed.some(option => option === value)
}

function filterList<T extends string>(value: unknown, allowed: readonly T[], fallback: T[]): T[] {
  return Array.isArray(value) && value.every(entry => isOneOf(entry, allowed))
    ? allowed.filter(entry => value.includes(entry)) : fallback
}

function themeIds(atlas: Atlas) {
  return atlas.routes.filter(route => route.kind === 'thematic').map(route => route.id)
}

function checkedSettings(value: Record<string, unknown>, fallback: ViewSettings, atlas: Atlas): ViewSettings {
  const year = isOneOf(value.year, atlas.years) ? value.year : fallback.year
  const themes = themeIds(atlas)
  const fallbackTheme = themes.includes(fallback.themeId) ? fallback.themeId : themes[0] ?? ''
  const country = typeof value.country === 'string' && [...atlas.races.values()].some(race =>
    race.organizer === 'overseas' && race.country === value.country && atlas.editions.has(`${year}:${race.id}`)) ? value.country : undefined
  const defaultCountry = [...atlas.races.values()].some(race =>
    race.organizer === 'overseas' && race.country === fallback.country && atlas.editions.has(`${year}:${race.id}`)) ? fallback.country : ''
  return {
    year,
    kind: value.kind === 'basic' || value.kind === 'thematic' && themes.length ? value.kind
      : fallback.kind === 'thematic' && !themes.length ? 'basic' : fallback.kind,
    categoryId: isOneOf(value.categoryId, categoryIds) ? value.categoryId : fallback.categoryId,
    themeId: isOneOf(value.themeId, themes) ? value.themeId : fallbackTheme,
    host: isOneOf(value.host, hosts) ? value.host : fallback.host,
    country: value.country === '' ? '' : country ?? defaultCountry,
    grades: filterList(value.grades, allGrades, fallback.grades),
    districts: filterList(value.districts, allRegions, fallback.districts),
    overseasScope: value.overseasScope === 'all' || value.overseasScope === 'major' ? value.overseasScope : fallback.overseasScope,
    showLocalStakes: typeof value.showLocalStakes === 'boolean' ? value.showLocalStakes : fallback.showLocalStakes,
    showReference: typeof value.showReference === 'boolean' ? value.showReference : fallback.showReference,
    showProvisional: typeof value.showProvisional === 'boolean' ? value.showProvisional : fallback.showProvisional,
  }
}

function restore(atlas: Atlas, stored: string | null) {
  const defaults = initialSettings(atlas)
  try {
    const data: unknown = JSON.parse(stored ?? 'null')
    return data && typeof data === 'object' && 'version' in data && data.version === 1
      ? checkedSettings(data as Record<string, unknown>, defaults, atlas) : defaults
  } catch {
    return defaults
  }
}

const shareKeys = ['year', 'category', 'theme', 'race', 'host', 'country', 'grades', 'districts', 'overseas', 'local', 'reference', 'provisional']

export function preferredRaceView(atlas: Atlas, view: ViewSettings, raceId: string, year = view.year): ViewSettings {
  const route = routeForRace(atlas, raceId, year)
  const edition = atlas.editions.get(`${year}:${raceId}`)
  const category = route?.kind === 'basic' && edition ? categoryForRoute(route, edition) : undefined
  if (category) {
    return view.year === year && view.kind === 'basic' && view.categoryId === category.id
      ? view : { ...view, year, kind: 'basic', categoryId: category.id }
  }
  if (route?.kind === 'thematic' && (view.year !== year || view.kind !== 'thematic' || view.themeId !== route.id)) {
    return { ...view, year, kind: 'thematic', themeId: route.id }
  }
  return view
}

export function readView(atlas: Atlas, stored: string | null, url: URL) {
  const saved = restore(atlas, stored)
  const params = url.searchParams
  const year = params.get('year')
  const boolean = (key: string) => params.get(key) === '1' ? true : params.get(key) === '0' ? false : undefined
  const list = (key: string) => params.get(key) === '' ? [] : params.get(key)?.split(',')
  const themeId = params.get('theme')
  const categoryId = params.get('category')
  const themes = themeIds(atlas)
  const kind = themeId && themes.includes(themeId) ? 'thematic'
    : categoryId && categoryIds.includes(categoryId) ? 'basic' : undefined
  let view = checkedSettings({
    year: year ? Number(year) : undefined, themeId, categoryId, kind,
    host: params.get('host'), country: params.get('country'), grades: list('grades'), districts: list('districts'),
    overseasScope: params.get('overseas'), showLocalStakes: boolean('local'),
    showReference: boolean('reference'), showProvisional: boolean('provisional'),
  }, saved, atlas)
  const race = params.get('race')
  const raceId = race && atlas.editions.has(`${view.year}:${race}`) ? race : undefined
  if (raceId) {
    const member = view.kind === 'thematic'
      ? atlas.routes.find(route => route.id === view.themeId)?.memberships.some(item => item.year === view.year && item.raceId === raceId)
      : categoryRaces(atlas, categories.find(category => category.id === view.categoryId)!, view.year).some(item => item.id === raceId)
    if (!kind || !member) view = preferredRaceView(atlas, view, raceId)
  }
  return { view, raceId }
}

export function clearViewParams(url: URL) {
  const target = new URL(url)
  for (const key of shareKeys) target.searchParams.delete(key)
  return target
}

export function shareView(url: URL, view: ViewSettings, raceId?: string) {
  const target = clearViewParams(url)
  const params = new URLSearchParams({
    year: String(view.year), ...(view.kind === 'basic' ? { category: view.categoryId } : { theme: view.themeId }),
    host: view.host, overseas: view.overseasScope, local: view.showLocalStakes ? '1' : '0',
    grades: view.grades.join(','), districts: view.districts.join(','), country: view.country,
    reference: view.showReference ? '1' : '0', provisional: view.showProvisional ? '1' : '0',
  })
  if (raceId) params.set('race', raceId)
  params.forEach((value, key) => target.searchParams.set(key, value))
  return target.href
}

export function routeForRace(atlas: Atlas, raceId: string, year: number) {
  const edition = atlas.editions.get(`${year}:${raceId}`)
  if (!edition) return undefined
  const routes = atlas.routes.filter(route => route.memberships.some(member => member.year === year && member.raceId === raceId))
  return routes.find(route => route.kind === 'basic' && categoryForRoute(route, edition)) ?? routes[0]
}

export function describeFilters(view: ViewSettings, localTheme: boolean) {
  const scope = [view.host === 'all' ? '全開催区分' : hostLabels[view.host]]
  if (view.host === 'overseas' && view.country) scope.push(countryLabel(view.country))
  if (view.host === 'all' || view.host === 'overseas') {
    scope.push(view.overseasScope === 'major' ? '主要海外競走のみ' : '全海外競走')
  }
  if (view.host === 'all' || view.host === 'local') {
    scope.push(view.showLocalStakes || localTheme ? '地方独自重賞を含む' : '地方はダートグレードのみ')
    if (view.districts.length < allRegions.length) {
      const districts = localRegions.filter(([id]) => view.districts.includes(id)).map(([, label]) => label)
      scope.push(districts.length ? districts.join('・') : '開催地区の選択なし')
    }
  }
  if (view.grades.length < allGrades.length) {
    const grades = gradeGroups.filter(([id]) => view.grades.includes(id)).map(([, label]) => label)
    scope.push(grades.length ? grades.join('・') : '格付けの選択なし')
  }
  if (!view.showProvisional) scope.push('確定所属のみ')
  scope.push(view.showReference ? '過年度の参考競走を含む' : '過年度の参考競走を非表示')
  return scope.join(' ／ ')
}
