import { describe, expect, it } from 'vitest'
import rawCatalog from '../data/catalog.json'
import type { Catalog, RaceEdition } from '../src/domain/catalog.ts'
import { classifyOverseas } from '../src/domain/overseas-importance.ts'
import { cardGradeLabel, displayedGrade } from '../src/atlas/graph-data.ts'
import { cardStatuses } from '../src/atlas/race-status.tsx'

const catalog = rawCatalog as Catalog
const edition = (id: string) => catalog.editions.find(item => item.raceId === id)!

describe('overseas importance', () => {
  it('counts each year once across affiliations and uses the preceding five years', () => {
    const raceId = 'os-hk-cup'
    const starts = [
      { year: 2021, affiliation: 'jra' },
      { year: 2022, affiliation: 'local' },
      { year: 2022, affiliation: 'jra' },
      { year: 2024, affiliation: 'jra' },
      { year: 2027, affiliation: 'jra' },
    ]
    const years = [2022, 2024, 2026]
    const twice = classifyOverseas(catalog, 2027, { years, groups: [{ raceId, starts }] })
    expect(twice.byRace.get(raceId)).toMatchObject({ major: false, startYears: [2022, 2024] })
    expect(twice.missingYears).toEqual([2023, 2025])
    expect(twice.partialYears).toEqual([2026])
    const three = classifyOverseas(catalog, 2027, { years, groups: [
      { raceId, starts }, { raceId, starts: [{ year: 2026, affiliation: 'local' }] },
    ] })
    expect(three.byRace.get(raceId)).toMatchObject({ major: true, meetsHistory: true, startYears: [2022, 2024, 2026] })
    const next = classifyOverseas({ ...catalog, editions: [{ ...edition(raceId), year: 2028 }] }, 2028,
      { years: [...years, 2027], groups: [{ raceId, starts }] })
    expect(next.period).toEqual({ first: 2023, last: 2027 })
    expect(next.byRace.get(raceId)?.startYears).toEqual([2024, 2027])
  })

  it('honors individual and series overrides even without historical starts', () => {
    const futureId = 'os-us-bc-example'
    const example = { ...catalog.races.find(race => race.id === 'os-us-bc-turf')!, id: futureId }
    const result = classifyOverseas({
      races: [...catalog.races, example], editions: [...catalog.editions, { ...edition('os-us-bc-turf'), raceId: futureId }],
    }, 2027, { years: [], groups: [] })
    const bc = [...result.byRace].filter(([id]) => id.startsWith('os-us-bc-'))
    expect(bc).toHaveLength(15)
    expect(bc.every(([, value]) => value.major && value.special === 'ブリーダーズカップ')).toBe(true)
    for (const id of ['os-fr-foy', 'os-fr-niel', 'os-au-golden-eagle', 'os-us-churchill']) {
      expect(result.byRace.get(id)).toMatchObject({ major: true, meetsHistory: false, startYears: [] })
    }
    expect(result.byRace.get('os-fr-vermeille')?.major).toBe(false)
    expect(result.missingOverrides).toEqual([])
    expect(classifyOverseas({ races: [], editions: [] }, 2027).missingOverrides).toContain('チャーチルダウンズステークス')
  })

  it('classifies 84 overseas editions without changing the catalog', () => {
    const result = classifyOverseas(catalog, 2027)
    expect(catalog.races.filter(race => !race.id.startsWith('local-'))).toHaveLength(340)
    expect(catalog.connections.filter(edge => !edge.routeId.startsWith('theme-local-'))).toHaveLength(110)
    expect(result.byRace.size).toBe(84)
    const major = [...result.byRace.values()].filter(value => value.major)
    expect(major).toHaveLength(47)
    expect(major.filter(value => value.meetsHistory)).toHaveLength(34)
    expect(major.filter(value => !value.meetsHistory && value.special)).toHaveLength(13)
  })
})

describe('race card presentation', () => {
  it('adds parentheses to reference grades while filters retain the raw grade', () => {
    const referenceOnly = edition('os-hk-cup')
    for (const [grade, label] of [['GI', '(G1)'], ['GII', '(G2)'], ['GIII', '(G3)'], ['L', '(L)'], ['OP', '(OP)']]) {
      const example: RaceEdition = { ...referenceOnly, historicalReference: { ...referenceOnly.historicalReference!, grade } }
      expect(cardGradeLabel(example)).toBe(label)
      expect(displayedGrade(example)).toBe(grade)
    }
    expect(cardGradeLabel({ ...referenceOnly, grade: { state: 'known', value: 'GII' } })).toBe('GⅡ')
  })

  it('displays independent statuses and combines the two grade states into one icon', () => {
    const conditions = edition('jra-0204')
    expect(cardStatuses(conditions).map(state => state.kind)).toEqual(['conditions', 'grade'])
    expect(cardStatuses({ ...conditions, gradeProvisional: true }).filter(state => state.kind === 'grade'))
      .toEqual([{ kind: 'grade', label: '格付け暫定・審査待ち' }])
    expect(cardStatuses(edition('os-hk-cup'))).toEqual([{ kind: 'fixture', label: '2027年開催未確認' }])
    expect(cardStatuses(edition('os-fr-arc')).map(state => state.kind)).toEqual(['conditions'])
  })
})
