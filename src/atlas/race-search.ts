import type { Race, RaceEdition } from '../domain/catalog.ts'
import type { Atlas } from './graph-data.ts'

export interface SearchRace {
  race: Race
  edition: RaceEdition
  names: string[]
}

export function normalizeRaceName(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[\p{Z}\p{P}\s]+/gu, '')
}

export function raceSearchIndex(atlas: Atlas, year: number): SearchRace[] {
  return [...atlas.races.values()].flatMap(race => {
    const edition = atlas.editions.get(`${year}:${race.id}`) ??
      atlas.years.map(editionYear => atlas.editions.get(`${editionYear}:${race.id}`)).find(Boolean)
    if (!edition) return []
    const names = [edition.officialName, race.name, race.shortName, ...race.aliases, ...(race.formerNames ?? []), race.overseas?.localName]
    return [{ race, edition, names: [...new Set(names.flatMap(name => name ? [normalizeRaceName(name)] : []))] }]
  })
}

export function searchRaces(index: SearchRace[], query: string) {
  const needle = normalizeRaceName(query)
  if (!needle) return []
  return index.flatMap(item => {
    const score = item.names.includes(needle) ? 0 : item.names.some(name => name.startsWith(needle)) ? 1
      : item.names.some(name => name.includes(needle)) ? 2 : -1
    return score < 0 ? [] : [{ item, score }]
  }).sort((a, b) => a.score - b.score || a.item.race.name.localeCompare(b.item.race.name, 'ja') ||
    a.item.race.id.localeCompare(b.item.race.id)).map(({ item }) => item)
}
