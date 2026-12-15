import type { RaceEdition, Route, Surface } from '../domain/catalog.ts'
import { compareRaces, femaleOnly, known, routeAge, routeRaces } from './graph-data.ts'
import type { AgeScope, Atlas, TimelineRace } from './graph-data.ts'

export interface Category {
  id: string
  name: string
  age: AgeScope
  surface: Surface
  sexScope?: 'mixed' | 'female'
}

export const categories: Category[] = [
  { id: 'juvenile-turf', name: '2歳芝牡馬・混合', age: 'juvenile', surface: 'turf', sexScope: 'mixed' },
  { id: 'juvenile-turf-female', name: '2歳芝牝馬', age: 'juvenile', surface: 'turf', sexScope: 'female' },
  { id: 'juvenile-dirt', name: '2歳ダート全体', age: 'juvenile', surface: 'dirt' },
  { id: 'three-turf', name: '3歳芝牡馬・混合', age: 'three', surface: 'turf', sexScope: 'mixed' },
  { id: 'three-turf-female', name: '3歳芝牝馬', age: 'three', surface: 'turf', sexScope: 'female' },
  { id: 'three-dirt', name: '3歳ダート牡馬・混合', age: 'three', surface: 'dirt', sexScope: 'mixed' },
  { id: 'three-dirt-female', name: '3歳ダート牝馬', age: 'three', surface: 'dirt', sexScope: 'female' },
  { id: 'adult-turf', name: '古馬芝牡馬・混合', age: 'adult', surface: 'turf', sexScope: 'mixed' },
  { id: 'adult-turf-female', name: '古馬芝牝馬', age: 'adult', surface: 'turf', sexScope: 'female' },
  { id: 'adult-dirt', name: '古馬ダート牡馬・混合', age: 'adult', surface: 'dirt', sexScope: 'mixed' },
  { id: 'adult-dirt-female', name: '古馬ダート牝馬', age: 'adult', surface: 'dirt', sexScope: 'female' },
  { id: 'jump', name: '障害重賞', age: 'open', surface: 'jump' },
]

const femaleRoute = (route: Route) => route.criteria.sexes?.length === 1 && route.criteria.sexes[0] === 'female'

function matchesRoute(category: Category, route: Route) {
  return (route.kind ?? 'basic') === 'basic' && route.criteria.surface === category.surface &&
    (category.surface === 'jump' || routeAge(route) === category.age)
}

export function categoryForRoute(route: Route, edition: RaceEdition) {
  const matches = categories.filter(category => matchesRoute(category, route))
  return (femaleRoute(route) || femaleOnly(edition.sexes, edition.historicalReference) ? matches.find(category => category.sexScope === 'female') : undefined)
    ?? matches.find(category => category.sexScope !== 'female')
}

function membershipOrder(item: TimelineRace) {
  const classification = item.membership.classification
  return (classification?.status === 'provisional' ? 0 : 4)
    + (classification?.standing === 'primary' ? 2 : 0) + (classification?.role === 'target' ? 1 : 0)
}

export function categoryRaces(atlas: Atlas, category: Category, year: number) {
  const byEdition = new Map<string, TimelineRace>()
  for (const route of atlas.routes.filter(item => matchesRoute(category, item))) {
    for (const item of routeRaces(atlas, route, year)) {
      const restrictedToFemales = femaleOnly(item.edition.sexes, item.edition.historicalReference)
      if (category.sexScope === 'mixed' && restrictedToFemales) continue
      if (category.sexScope === 'female' && !femaleRoute(route) && !restrictedToFemales) continue
      const key = `${year}:${item.id}`
      const previous = byEdition.get(key)
      if (!previous || membershipOrder(item) > membershipOrder(previous)) byEdition.set(key, item)
    }
  }
  return [...byEdition.values()].sort(compareRaces)
}

const flatBands = [
  { id: 'sprint', name: '短距離', min: 1000, max: 1499 },
  { id: 'mile', name: 'マイル', min: 1500, max: 1799 },
  { id: 'middle', name: '中距離', min: 1800, max: 2199 },
  { id: 'extended', name: '中長距離', min: 2200, max: 2599 },
  { id: 'long', name: '長距離', min: 2600, max: Infinity },
] as const

export const flatColumns = flatBands.map(({ id, name, min, max }) => ({
  id, name, range: max === Infinity ? `${min.toLocaleString('ja-JP')}m以上`
    : `${min.toLocaleString('ja-JP')}–${max.toLocaleString('ja-JP')}m`,
}))
const jumpColumn = { id: 'jump', name: '障害', range: '障害距離' }
const shortColumn = { id: 'under', name: '1,000m未満', range: '平地' }
const unknownColumn = { id: 'unknown', name: '距離未確定', range: '当年度の公表待ち・不明' }

export function distanceColumn(edition: RaceEdition): string {
  const meters = known(edition.distanceMeters) ?? edition.historicalReference?.distanceMeters
  if (meters === undefined) return unknownColumn.id
  if ((known(edition.surface) ?? edition.historicalReference?.surface) === 'jump') return jumpColumn.id
  if (edition.localStakes && meters < 1000) return 'sprint'
  return flatBands.find(band => meters >= band.min && meters <= band.max)?.id ?? shortColumn.id
}

export function buildMatrix(items: TimelineRace[], referenceItems = items, isJump = false) {
  const columnIds = new Set(referenceItems.map(item => distanceColumn(item.edition)))
  const hasFlat = flatColumns.some(column => columnIds.has(column.id)) || columnIds.has(shortColumn.id)
  const columns = [
    ...(columnIds.has(shortColumn.id) ? [shortColumn] : []),
    ...(!isJump && (hasFlat || !columnIds.size) ? flatColumns : []),
    ...(isJump || columnIds.has(jumpColumn.id) ? [jumpColumn] : []),
    ...(columnIds.has(unknownColumn.id) ? [unknownColumn] : []),
  ]
  const sprintIncludesUnder1000 = referenceItems.some(item => item.edition.localStakes
    && (known(item.edition.distanceMeters) ?? item.edition.historicalReference?.distanceMeters ?? Infinity) < 1000)
  const cells = new Map<string, TimelineRace[]>()
  const counts = new Map<number, number>()
  for (const item of [...items].sort(compareRaces)) {
    const month = item.month ?? 13
    const key = `${month}:${distanceColumn(item.edition)}`
    const cell = cells.get(key) ?? []
    cell.push(item)
    cells.set(key, cell)
    counts.set(month, (counts.get(month) ?? 0) + 1)
  }
  const months = Array.from({ length: counts.has(13) ? 13 : 12 }, (_, index) => index + 1)
  return { columns: sprintIncludesUnder1000
    ? columns.map(column => column.id === 'sprint' ? { ...column, range: '1,500m未満' } : column)
    : columns, cells, counts, months }
}
