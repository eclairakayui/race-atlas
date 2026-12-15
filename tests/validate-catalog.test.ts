import { describe, expect, it } from 'vitest'
import productionCatalog from '../data/catalog.json'
import { validateCatalog } from '../src/domain/validate-catalog.ts'
import { fictionalCatalog } from './fixtures/fictional-catalog.ts'

function issuesFor(input: unknown) {
  const result = validateCatalog(input)
  if (result.ok) throw new Error('Expected catalog validation to fail')
  return result.issues
}

describe('catalog validation', () => {
  it('accepts the empty catalog and all four field states', () => {
    expect(validateCatalog({ schemaVersion: 1, races: [], editions: [], routes: [], connections: [] }).ok).toBe(true)
    expect(validateCatalog(fictionalCatalog()).ok).toBe(true)
  })

  it('validates the production catalog', () => {
    expect(validateCatalog(productionCatalog).ok).toBe(true)
  })

  it('rejects a retrograde same-year connection', () => {
    const catalog = fictionalCatalog()
    catalog.editions[1].date = { state: 'known', value: '2027-03-01' }
    catalog.editions[1].sourceUrls = ['https://example.invalid/race-date']
    expect(issuesFor(catalog)).toContainEqual({
      path: '/connections/0', message: 'Source race must run before target race',
    })
  })

  it('rejects a known mixed race in a female-only basic route and duplicate primary routes', () => {
    const catalog = fictionalCatalog()
    const [first] = catalog.routes
    const classification = {
      standing: 'primary', method: 'automatic', status: 'confirmed', reason: 'Fixture',
      sourceUrls: ['https://example.invalid/route'], role: 'participant',
    } as const
    first.kind = 'basic'
    first.criteria.sexes = ['female']
    first.memberships = first.memberships.map(member => ({
      ...member, classification: { ...classification, sourceUrls: [...classification.sourceUrls] },
    }))
    catalog.routes.push({ ...first, id: 'another-basic-route', criteria: { ...first.criteria, sexes: null } })
    const issues = issuesFor(catalog)
    expect(issues).toContainEqual({
      path: '/routes/0/memberships/0', message: 'Race edition contradicts route criteria',
    })
    expect(issues).toContainEqual(expect.objectContaining({ path: '/routes/1/memberships/0' }))
  })

  it('rejects a provisional route with no earlier evidence year', () => {
    const catalog = fictionalCatalog()
    const [route] = catalog.routes
    route.memberships[0].classification = {
      standing: 'primary', method: 'manual', status: 'provisional', reason: 'Fixture',
      sourceUrls: ['https://example.invalid/route'], role: 'participant', sourceYear: 2027,
    }
    expect(issuesFor(catalog)).toContainEqual({
      path: '/routes/0/memberships/0', message: 'Provisional memberships require an earlier evidence year',
    })
  })

  it('accepts separate editions by year and membership in multiple routes', () => {
    const catalog = fictionalCatalog()
    const [edition] = catalog.editions
    const [route] = catalog.routes
    catalog.editions.push({ ...edition, year: 2026, date: { state: 'pending' } })
    catalog.routes.push({ ...route, id: 'another-route', parentId: route.id })
    route.memberships.push({ year: 2026, raceId: edition.raceId })
    expect(validateCatalog(catalog).ok).toBe(true)
  })

  it.each([
    null,
    { state: 'known' },
    { state: 'pending', value: '2027-04-01' },
    { state: 'known', value: '2027-02-29' },
  ])('rejects an invalid date field (%j)', date => {
    const catalog = fictionalCatalog()
    const [edition, ...rest] = catalog.editions
    const input = { ...catalog, editions: [{ ...edition, date }, ...rest] }
    expect(issuesFor(input)).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: '/editions/0/date' })]),
    )
  })

  it('rejects unexpected properties and non-web source URLs', () => {
    const catalog = fictionalCatalog()
    catalog.editions[0].sourceUrls = ['file:///edition']
    expect(issuesFor({ ...catalog, unexpected: true })).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: '/unexpected' }),
      expect.objectContaining({ path: '/editions/0/sourceUrls/0' }),
    ]))
  })

  it('rejects duplicate records, memberships and connections', () => {
    const catalog = fictionalCatalog()
    catalog.races.push(catalog.races[0])
    catalog.editions.push(catalog.editions[0])
    catalog.routes[0].memberships.push(catalog.routes[0].memberships[0])
    catalog.routes.push(catalog.routes[0])
    catalog.connections.push(catalog.connections[0])
    expect(issuesFor(catalog).map(issue => issue.path)).toEqual(expect.arrayContaining([
      '/races/2/id', '/editions/2', '/routes/0/memberships/2', '/routes/1/id', '/connections/1',
    ]))
  })

  it('rejects references to missing races, editions and routes', () => {
    const catalog = fictionalCatalog()
    catalog.editions[1].raceId = 'missing-race'
    catalog.routes[0].parentId = 'missing-parent'
    catalog.routes[0].memberships[0].year = 2026
    catalog.connections[0].routeId = 'missing-route'
    catalog.connections[0].fromRaceId = 'missing-source'
    expect(issuesFor(catalog).map(issue => issue.path)).toEqual(expect.arrayContaining([
      '/editions/1/raceId', '/routes/0/parentId', '/routes/0/memberships/0',
      '/connections/0/routeId', '/connections/0/fromRaceId', '/connections/0/toRaceId',
    ]))
  })

  it('rejects circular route ancestry and self-connections', () => {
    const catalog = fictionalCatalog()
    const [route] = catalog.routes
    route.parentId = 'another-route'
    catalog.routes.push({ ...route, id: 'another-route', parentId: route.id })
    catalog.connections[0].toRaceId = catalog.connections[0].fromRaceId
    expect(issuesFor(catalog).map(issue => issue.path)).toEqual(expect.arrayContaining([
      '/routes/0/parentId', '/connections/0/toRaceId',
    ]))
  })

  it('checks the date year, age ranges and source requirements', () => {
    const catalog = fictionalCatalog()
    catalog.editions[0].date = { state: 'known', value: '2026-03-01' }
    catalog.editions[0].age = { state: 'known', value: { min: 4, max: 3 } }
    catalog.routes[0].criteria.age = { min: 4, max: 3 }
    catalog.editions[0].sourceUrls = []
    catalog.connections[0].sourceUrls = []
    expect(issuesFor(catalog).map(issue => issue.path)).toEqual(expect.arrayContaining([
      '/editions/0/date/value', '/editions/0/age/value', '/routes/0/criteria/age',
      '/editions/0/sourceUrls', '/connections/0/sourceUrls',
    ]))
  })

  it('requires sources for provisional announcements and known values in pending editions', () => {
    const catalog = fictionalCatalog()
    const [, pending] = catalog.editions
    pending.publicationStatus = 'provisional'
    expect(issuesFor(catalog).map(issue => issue.path)).toContain('/editions/1/sourceUrls')
    pending.publicationStatus = 'pending'
    pending.distanceMeters = { state: 'known', value: 1200 }
    expect(issuesFor(catalog).map(issue => issue.path)).toContain('/editions/1/sourceUrls')
  })

  it('requires ordinary connections to stay within the route', () => {
    const catalog = fictionalCatalog()
    catalog.routes[0].memberships.pop()
    expect(issuesFor(catalog).map(issue => issue.path)).toContain('/connections/0/toRaceId')
  })

  it.each(['routeSwitch', 'overseasCampaign'] as const)('allows %s to lead outside the route', kind => {
    const catalog = fictionalCatalog()
    catalog.routes[0].memberships.pop()
    catalog.connections[0].kind = kind
    expect(validateCatalog(catalog).ok).toBe(true)
    catalog.routes[0].memberships.pop()
    expect(issuesFor(catalog).map(issue => issue.path)).toContain('/connections/0/fromRaceId')
  })
})
