import type { Catalog, Connection, ConnectionKind, Field, Race, RaceEdition, Route, RouteMembership } from '../domain/catalog.ts'

export const gradeGroups = [
  ['gi', 'GⅠ'], ['gii', 'GⅡ'], ['giii', 'GⅢ'], ['jump', '障害重賞'],
  ['listed', 'リステッド'], ['op', 'OP'], ['local-stakes', '地方独自重賞'], ['other', 'その他・未確定'],
] as const
export type GradeGroup = typeof gradeGroups[number][0]

export const connectionStyles = {
  officialTrial: { label: '公式トライアル', color: '#287750' },
  priorityEntry: { label: '優先出走権', color: '#3065a5' },
  selectionReference: { label: '選定参考競走', color: '#785e30' },
  majorRotation: { label: '主要ローテーション', color: '#58625e' },
  otherRotation: { label: 'その他のローテーション', color: '#6e7773' },
  routeSwitch: { label: '別路線への転向', color: '#79569e' },
  overseasCampaign: { label: '海外遠征', color: '#a24c22' },
} satisfies Record<ConnectionKind, { label: string; color: string }>

export type RouteKind = 'basic' | 'thematic'
export const hostFilters = [['all', 'すべて'], ['jra', '中央開催'], ['local', '地方開催'], ['overseas', '海外開催']] as const
export type HostFilter = typeof hostFilters[number][0]
export const hostLabels = { jra: '中央開催', local: '地方開催', overseas: '海外開催' }
const regions = new Intl.DisplayNames('ja', { type: 'region' })
export const countryLabel = (country: string) => regions.of(country) ?? country
const shortCountries: Record<string, string> = { AE: 'UAE', AU: '豪州', GB: 'イギリス', HK: '香港', SA: 'サウジ', US: 'アメリカ' }
export const countryBadge = (country: string) => shortCountries[country] ?? countryLabel(country)
export type AgeScope = 'juvenile' | 'three' | 'adult' | 'open'
export const surfaceOptions = { turf: '芝', dirt: 'ダート', jump: '障害' }
export const roleLabels = { target: '目標競走', prep: '前哨戦', participant: '所属競走' }
const stateLabels = { pending: '未確定', unknown: '不明', notApplicable: '該当なし' }

export interface TimelineRace {
  id: string
  race: Race
  edition: RaceEdition
  routeId: string
  membership: RouteMembership
  date?: string
  month?: number
}

export function known<T>(field: Field<T>): T | undefined {
  return field.state === 'known' ? field.value : undefined
}

export function referenceOnly(edition: RaceEdition): boolean {
  return edition.publicationStatus === 'pending' && Boolean(edition.historicalReference)
}

export function displayedGrade(edition: RaceEdition) {
  return known(edition.grade) ?? edition.historicalReference?.grade
}

export function cardGradeLabel(edition: RaceEdition): string {
  if (known(edition.grade) || !edition.historicalReference?.grade) return fieldLabel(edition.grade, gradeLabel)
  if (edition.localStakes) return `(${gradeLabel(edition.historicalReference.grade)})`
  const grade = gradeLabel(edition.historicalReference.grade).replace('Ⅰ', '1').replace('Ⅱ', '2').replace('Ⅲ', '3')
  return `(${grade})`
}

export function currentMonth(edition: RaceEdition) {
  const date = known(edition.date) ?? edition.meetingDates?.start
  return date ? Number(date.slice(5, 7)) : edition.scheduledMonth
}

function monthOf(date: string) { return Number(date.slice(5, 7)) }
function shortDate(date: string) { return `${monthOf(date)}/${Number(date.slice(8, 10))}` }

export function placedMonth(edition: RaceEdition) {
  const reference = edition.historicalReference
  return currentMonth(edition) ?? reference?.month ?? (reference?.date ? monthOf(reference.date) : undefined)
}

export function meetingTiming({ start, end }: NonNullable<RaceEdition['meetingDates']>) {
  return `${shortDate(start)}–${monthOf(start) === monthOf(end) ? Number(end.slice(8, 10)) : shortDate(end)}`
}

function referenceDay(edition: RaceEdition) {
  const date = edition.historicalReference?.date
  return date && monthOf(date) === placedMonth(edition) ? date : undefined
}

export function displayTiming(edition: RaceEdition): string {
  const date = known(edition.date)
  if (date) return dateLabel(date)
  if (edition.meetingDates) return meetingTiming(edition.meetingDates)
  const month = currentMonth(edition)
  const day = referenceDay(edition)
  if (day) return `${month ? `${month}月 ` : ''}(${shortDate(day)})`
  const placement = placedMonth(edition)
  return month ? raceTiming(undefined, month) : placement ? `(${placement}月)` : raceTiming(undefined, undefined)
}

export function venueLabel(edition: RaceEdition) {
  const reference = edition.historicalReference?.venue
  return known(edition.venue) ?? (reference ? `(${reference})` : fieldLabel(edition.venue))
}

export function displayDistance(edition: RaceEdition) {
  const surface = known(edition.surface)
  const referenceSurface = edition.historicalReference?.surface
  const surfaceLabel = surface ? surfaceOptions[surface] : referenceSurface ? `(${surfaceOptions[referenceSurface]})` : ''
  const meters = known(edition.distanceMeters)
  const reference = edition.historicalReference?.distanceMeters
  const number = meters === undefined ? reference : meters
  if (number === undefined) return `${surfaceLabel}${fieldLabel(edition.distanceMeters)}`
  const label = `${number.toLocaleString('ja-JP')}m`
  return `${surfaceLabel}${meters === undefined ? `(${label})` : label}`
}

export function fieldLabel<T>(field: Field<T>, format = (value: T) => String(value)): string {
  return field.state === 'known' ? format(field.value) : stateLabels[field.state]
}

export function dateLabel(date: string): string {
  const [, month, day] = date.split('-')
  return `${Number(month)}月${Number(day)}日`
}

export function gradeLabel(grade: string): string {
  return grade.normalize('NFKC').replace(/^J[・.]?G/i, 'J・G').replace(/III$/, 'Ⅲ').replace(/II$/, 'Ⅱ').replace(/I$/, 'Ⅰ')
}

export function gradeGroup(grade: string | undefined): GradeGroup {
  const value = grade?.normalize('NFKC').toUpperCase().replaceAll('・', '').replaceAll('.', '')
  if (value === 'GI' || value === 'JPNI') return 'gi'
  if (value === 'GII' || value === 'JPNII') return 'gii'
  if (value === 'GIII' || value === 'JPNIII') return 'giii'
  if (value?.startsWith('JG')) return 'jump'
  if (value === 'L') return 'listed'
  if (value === 'OP') return 'op'
  return 'other'
}

export function gradeTone(grade: string | undefined): GradeGroup {
  return gradeGroup(grade?.normalize('NFKC').replace(/^J[・.]?G/i, 'G'))
}

export function editionGradeGroup(edition: RaceEdition): GradeGroup {
  return edition.localStakes ? 'local-stakes' : gradeGroup(displayedGrade(edition))
}

export function editionGradeTone(edition: RaceEdition): GradeGroup {
  return edition.localStakes ? 'local-stakes' : gradeTone(displayedGrade(edition))
}

export function compareRaces(a: TimelineRace, b: TimelineRace): number {
  const day = (item: TimelineRace) => {
    const date = item.date ?? item.edition.meetingDates?.start ?? referenceDay(item.edition)
    return Number(date?.slice(8, 10) ?? 32)
  }
  return (a.month ?? 13) - (b.month ?? 13) ||
    day(a) - day(b) || Number(!a.date) - Number(!b.date) || a.id.localeCompare(b.id)
}

export function createAtlas(catalog: Catalog) {
  return {
    races: new Map(catalog.races.map(race => [race.id, race])),
    editions: new Map(catalog.editions.map(edition => [`${edition.year}:${edition.raceId}`, edition])),
    routes: catalog.routes,
    connections: catalog.connections,
    years: Array.from(new Set(catalog.editions.map(edition => edition.year))).sort((a, b) => b - a),
  }
}

export type Atlas = ReturnType<typeof createAtlas>

export function routeRaces(atlas: Atlas, route: Route, year: number): TimelineRace[] {
  const byId = new Map<string, TimelineRace>()
  for (const membership of route.memberships) {
    if (membership.year !== year || byId.has(membership.raceId)) continue
    const race = atlas.races.get(membership.raceId)
    const edition = atlas.editions.get(`${year}:${membership.raceId}`)
    if (!race || !edition) continue
    const date = known(edition.date)
    byId.set(race.id, { id: race.id, race, edition, routeId: route.id, membership, date,
      month: placedMonth(edition) })
  }
  return [...byId.values()].sort(compareRaces)
}

export function visibleRaces(items: TimelineRace[], grades: ReadonlySet<GradeGroup>, showProvisional: boolean, host: HostFilter = 'all', country = '', showReference = true) {
  return items.filter(item => {
    const classification = item.membership.classification
    return (host === 'all' || host === item.race.organizer) &&
      (host !== 'overseas' || !country || country === item.race.country) && grades.has(editionGradeGroup(item.edition)) &&
      (showReference || !referenceOnly(item.edition)) &&
      (showProvisional || classification?.status !== 'provisional')
  })
}

export function routeAge(route: Route): AgeScope {
  const age = route.criteria.age
  if (!age) return 'open'
  if (age.min === 2 && age.max === 2) return 'juvenile'
  if (age.min === 3 && age.max === 3) return 'three'
  return 'adult'
}

export function editionStatus(edition: RaceEdition) {
  if (referenceOnly(edition)) return `${edition.year}年開催未確認`
  const fields = [edition.date, edition.venue, edition.grade, edition.surface, edition.distanceMeters,
    edition.age, edition.sexes, edition.weight, edition.eligibility]
  if (edition.publicationStatus === 'pending') return '発表待ち'
  if (edition.publicationStatus === 'provisional' || fields.some(field => field.state === 'pending' || field.state === 'unknown')) {
    return '開催条件の一部が未確定'
  }
  return '開催条件確定'
}

export function historicRelation(edge: Connection): boolean {
  return Boolean(edge.sourceYears?.length && edge.sourceYears.every(year => year < edge.year))
}

export function femaleOnly(sexes: RaceEdition['sexes'], reference?: RaceEdition['historicalReference']): boolean {
  const values = known(sexes) ?? reference?.sexes
  return values?.length === 1 && values[0] === 'female'
}

export function raceTiming(date: string | undefined, month: number | undefined): string {
  return date ? dateLabel(date) : month ? `${month}月（日未確定）` : '開催日未確定'
}

export interface RelatedRace {
  id: string
  race: Race
  edition: RaceEdition
  relations: Connection[]
}

export function relatedRaces(atlas: Atlas, raceId: string, year: number, showReference = true) {
  const previous = new Map<string, RelatedRace>()
  const next = new Map<string, RelatedRace>()
  for (const edge of atlas.connections) {
    if (edge.year !== year || edge.verificationStatus !== 'verified') continue
    const incoming = edge.toRaceId === raceId
    if (!incoming && edge.fromRaceId !== raceId) continue
    const other = incoming ? edge.fromRaceId : edge.toRaceId
    const group = incoming ? previous : next
    const race = atlas.races.get(other)
    const edition = atlas.editions.get(`${year}:${other}`)
    if (!race || !edition || (!showReference && referenceOnly(edition))) continue
    const item = group.get(other) ?? { id: other, race, edition, relations: [] }
    item.relations.push(edge)
    group.set(other, item)
  }
  const ordered = (group: Map<string, RelatedRace>) => [...group.values()].sort((a, b) =>
    (known(a.edition.date) ?? '9999').localeCompare(known(b.edition.date) ?? '9999') || a.id.localeCompare(b.id))
  return { previous: ordered(previous), next: ordered(next) }
}
