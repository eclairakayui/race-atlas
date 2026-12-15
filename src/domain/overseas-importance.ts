import history from '@atlas/overseas.json'
import policy from '../../data/overseas/importance.json' with { type: 'json' }
import type { Catalog } from './catalog.ts'

interface StartHistory {
  years: readonly number[]
  groups: readonly {
    raceId: string | null
    starts: readonly { year: number; affiliation: string }[]
  }[]
}

interface ImportancePolicy {
  raceOverrides: readonly { id: string; name: string }[]
  seriesOverrides: readonly { idPrefix: string; name: string }[]
  partialHistoryYears: readonly number[]
}

export function classifyOverseas(catalog: Pick<Catalog, 'races' | 'editions'>, year: number,
  starts: StartHistory = history, settings: ImportancePolicy = policy) {
  const period = { first: year - 5, last: year - 1 }
  const years = Array.from({ length: 5 }, (_, index) => period.first + index)
  const available = new Set(starts.years)
  const missingYears = years.filter(value => !available.has(value))
  const partialYears = years.filter(value => available.has(value) && settings.partialHistoryYears.includes(value))
  const started = new Map<string, Set<number>>()
  // The ingestion pipeline records actual starters only, including the individually verified local starts.
  for (const group of starts.groups) {
    if (!group.raceId) continue
    const entries = started.get(group.raceId) ?? new Set<number>()
    for (const row of group.starts) {
      if (row.year >= period.first && row.year <= period.last && (row.affiliation === 'jra' || row.affiliation === 'local')) {
        entries.add(row.year)
      }
    }
    started.set(group.raceId, entries)
  }
  const overseas = catalog.races.filter(race => race.organizer === 'overseas')
  const editionIds = new Set(catalog.editions.filter(edition => edition.year === year).map(edition => edition.raceId))
  const missingOverrides = [
    ...settings.raceOverrides.filter(setting => !overseas.some(race => race.id === setting.id)).map(setting => setting.name),
    ...settings.seriesOverrides.filter(setting => !overseas.some(race => race.id.startsWith(setting.idPrefix))).map(setting => setting.name),
  ]
  const byRace = new Map(overseas.filter(race => editionIds.has(race.id)).map(race => {
    const startYears = [...(started.get(race.id) ?? [])].sort((a, b) => a - b)
    const raceOverride = settings.raceOverrides.find(setting => setting.id === race.id)
    const seriesOverride = settings.seriesOverrides.find(setting => race.id.startsWith(setting.idPrefix))
    const special = raceOverride?.name ?? seriesOverride?.name
    const meetsHistory = startYears.length >= 3
    return [race.id, { startYears, meetsHistory, special, major: meetsHistory || special !== undefined }] as const
  }))
  return { period, missingYears, partialYears, missingOverrides, byRace }
}

export type OverseasImportance = ReturnType<typeof classifyOverseas>
