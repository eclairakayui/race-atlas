import { describe, expect, it } from 'vitest'
import { projectCatalog, projectOverseasYears } from '../scripts/public-data.ts'
import { validateCatalog } from '../src/domain/validate-catalog.ts'
import { fictionalCatalog } from './fixtures/fictional-catalog.ts'

describe('publication data', () => {
  it('keeps schedules and relationships while dropping private text and source paths', () => {
    const catalog = fictionalCatalog()
    catalog.editions[0].eligibility = { state: 'known', value: 'PRIVATE ELIGIBILITY' }
    catalog.connections[0].evidence = 'PRIVATE EVIDENCE'
    catalog.connections[0].sourceUrls = ['https://example.invalid/source?PRIVATE-QUERY']
    catalog.routes[0].description = 'PRIVATE ROUTE DESCRIPTION'
    const copy = structuredClone(catalog)
    const result = projectCatalog(catalog)
    expect(validateCatalog(result).ok).toBe(true)
    expect(projectCatalog(result)).toEqual(result)
    expect(catalog).toEqual(copy)
    expect(result.editions[0].date).toEqual(catalog.editions[0].date)
    expect(result.connections[0]).toMatchObject({ fromRaceId: 'fictional-a', toRaceId: 'fictional-b', sourceUrls: ['https://example.invalid/'] })
    expect(JSON.stringify(result)).not.toContain('PRIVATE')
  })

  it('deduplicates years and strips individual names, dates, and source links', () => {
    const catalog = fictionalCatalog()
    catalog.races[0].organizer = 'overseas'
    const start = { year: 2025, affiliation: 'jra', horse: 'PRIVATE HORSE', trainer: 'PRIVATE TRAINER' }
    const output = projectOverseasYears({ years: [2026, 2025], groups: [
      { raceId: 'fictional-a', starts: [start, start, { year: 2026, affiliation: 'local' }] },
      { raceId: null, starts: [start] }, { raceId: 'fictional-b', starts: [start] },
    ] }, catalog)
    expect(output).toEqual({ years: [2025, 2026], groups: [{ raceId: 'fictional-a', starts: [
      { year: 2025, affiliation: 'jra' }, { year: 2026, affiliation: 'local' },
    ] }] })
  })
})
