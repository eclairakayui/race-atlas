import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import type { Catalog, Field } from '../src/domain/catalog.ts'
import { validateCatalog } from '../src/domain/validate-catalog.ts'

const held = '詳細は公開版の対象外です。'
const withholdDetail = (field: Field<string>): Field<string> => field.state === 'known'
  ? { state: 'known', value: held }
  : { state: field.state }

function pick<T, K extends keyof T>(item: T, fields: readonly K[]): Pick<T, K> {
  return Object.fromEntries(fields.filter(key => item[key] !== undefined).map(key => [key, item[key]])) as Pick<T, K>
}

const sourceUrls = (urls: string[]) => [...new Set(urls.map(value => {
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Dataset contains a source URL that requires manual review')
  }
  return `${url.origin}/`
}))]

export function projectCatalog(input: Catalog): Catalog {
  return {
    schemaVersion: 1,
    races: input.races.map(race => ({
      ...pick(race, ['id', 'name', 'shortName', 'aliases', 'formerNames', 'organizer', 'country']),
      ...(race.overseas && { overseas: { localName: race.overseas.localName, selectionReason: held } }),
    })),
    editions: input.editions.map(edition => ({
      ...pick(edition, ['raceId', 'year', 'officialName', 'organizerName', 'date', 'scheduledMonth', 'meetingDates', 'venue',
        'grade', 'gradeReview', 'gradeProvisional', 'gradeJurisdiction', 'surface', 'distanceMeters',
        'distanceOrigin', 'age', 'sexes', 'publicationStatus']),
      weight: withholdDetail(edition.weight),
      eligibility: withholdDetail(edition.eligibility),
      sourceUrls: sourceUrls(edition.sourceUrls),
      ...(edition.localStakes && { localStakes: { region: edition.localStakes.region } }),
      ...(edition.historicalReference && { historicalReference: {
        ...pick(edition.historicalReference, ['year', 'month', 'date', 'organizerName', 'venue', 'grade',
          'surface', 'distanceMeters', 'age', 'sexes']),
        sourceUrls: sourceUrls(edition.historicalReference.sourceUrls),
      } }),
    })),
    routes: input.routes.map(route => ({
      ...pick(route, ['id', 'name', 'kind', 'parentId', 'criteria']),
      description: held,
      memberships: route.memberships.map(member => ({
        ...pick(member, ['year', 'raceId']),
        ...(member.classification && { classification: {
          ...pick(member.classification, ['standing', 'method', 'status', 'sourceYear', 'role', 'season']),
          reason: held,
          sourceUrls: sourceUrls(member.classification.sourceUrls),
        } }),
      })),
      ...(route.seriesStatus && { seriesStatus: route.seriesStatus.map(entry => ({
        ...pick(entry, ['year', 'status']), reason: held, sourceUrls: sourceUrls(entry.sourceUrls),
      })) }),
    })),
    connections: input.connections.map(edge => ({
      ...pick(edge, ['fromRaceId', 'toRaceId', 'routeId', 'year', 'kind', 'verificationStatus', 'sourceYears']),
      evidence: held,
      sourceUrls: sourceUrls(edge.sourceUrls),
    })),
    ...(input.routeClassificationHolds && { routeClassificationHolds: input.routeClassificationHolds.map(entry => ({
      ...pick(entry, ['year', 'raceId']), reason: held,
    })) }),
  }
}

type History = { years: number[]; groups: { raceId: string | null; starts: { year: number; affiliation: string }[] }[] }

export function projectOverseasYears(input: History, catalog: Catalog): History {
  const overseas = new Set(catalog.races.filter(race => race.organizer === 'overseas').map(race => race.id))
  const years = [...new Set(input.years)].sort((a, b) => a - b)
  assert(years.every(year => Number.isInteger(year) && year >= 1900 && year < 2200), 'Invalid history year')
  const grouped = new Map<string, Map<string, { year: number; affiliation: string }>>()
  for (const { raceId, starts } of input.groups) {
    if (raceId === null || !overseas.has(raceId)) continue
    const observations = grouped.get(raceId) ?? new Map()
    for (const { year, affiliation } of starts) {
      if (years.includes(year) && (affiliation === 'jra' || affiliation === 'local')) {
        observations.set(`${year}:${affiliation}`, { year, affiliation })
      }
    }
    if (observations.size) grouped.set(raceId, observations)
  }
  return { years, groups: [...grouped.keys()].sort().map(raceId => ({
    raceId, starts: [...grouped.get(raceId)!.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, start]) => start),
  })) }
}

export function checkPublicData(directory: string) {
  const catalogBytes = readFileSync(join(directory, 'catalog.json'))
  const yearsBytes = readFileSync(join(directory, 'overseas-years.json'))
  const catalog = JSON.parse(catalogBytes.toString('utf8'))
  const years = JSON.parse(yearsBytes.toString('utf8'))
  assert(validateCatalog(catalog).ok, 'Invalid public catalog')
  assert(isDeepStrictEqual(catalog, projectCatalog(catalog)), 'Unexpected field or source link in public catalog')
  assert(isDeepStrictEqual(years, projectOverseasYears(years, catalog)), 'Unexpected value or field in public overseas summary')
  return createHash('sha256').update(catalogBytes).update('\0').update(yearsBytes).digest('hex')
}

if (import.meta.main) {
  const directory = '.jra-work/public-candidate'
  const input = JSON.parse(readFileSync('data/catalog.json', 'utf8'))
  const history = JSON.parse(readFileSync('data/overseas/history.json', 'utf8'))
  assert(validateCatalog(input).ok, 'Invalid local catalog')
  const output = projectCatalog(input)
  const validation = validateCatalog(output)
  if (!validation.ok) throw new Error(validation.issues.slice(0, 5).map(issue => `${issue.path} ${issue.message}`).join('\n'))
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'catalog.json'), `${JSON.stringify(output, null, 2)}\n`)
  writeFileSync(join(directory, 'overseas-years.json'), `${JSON.stringify(projectOverseasYears(history, output), null, 2)}\n`)
  console.log(`Candidate at ${directory} — awaiting data review. SHA-256: ${checkPublicData(directory)}`)
}
