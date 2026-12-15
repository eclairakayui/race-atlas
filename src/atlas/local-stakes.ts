import type { LocalRegion, RaceEdition } from '../domain/catalog.ts'
import type { TimelineRace } from './graph-data.ts'

export const localRegions = [
  ['hokkaido', '北海道'], ['iwate', '岩手'], ['nankan', '南関東'], ['kanazawa', '金沢'],
  ['tokai', '東海'], ['hyogo', '兵庫'], ['kochi', '高知'], ['saga', '佐賀'],
] as const

const regionNames = new Map<LocalRegion, string>(localRegions)

const venueRegions: Record<string, LocalRegion> = {
  門別: 'hokkaido', 盛岡: 'iwate', 水沢: 'iwate', 浦和: 'nankan', 船橋: 'nankan', 大井: 'nankan',
  川崎: 'nankan', 金沢: 'kanazawa', 笠松: 'tokai', 名古屋: 'tokai', 園田: 'hyogo', 姫路: 'hyogo',
  高知: 'kochi', 佐賀: 'saga',
}

export const isLocalTheme = (id: string) => id.startsWith('theme-local-')

export function localRegion(edition: RaceEdition): LocalRegion | undefined {
  return edition.localStakes?.region ?? (edition.venue.state === 'known' ? venueRegions[edition.venue.value] : undefined)
}

export function localRegionName(edition: RaceEdition) {
  const region = localRegion(edition)
  return region ? regionNames.get(region) : undefined
}

export function includesLocalRace(item: TimelineRace, showLocalStakes: boolean, districts: ReadonlySet<LocalRegion>) {
  if (item.race.organizer !== 'local') return true
  const region = localRegion(item.edition)
  if (region ? !districts.has(region) : districts.size !== localRegions.length) return false
  return !item.edition.localStakes || showLocalStakes
}
