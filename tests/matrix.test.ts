import { describe, expect, it } from 'vitest'
import rawCatalog from '../data/catalog.json'
import type { Catalog, RaceEdition } from '../src/domain/catalog.ts'
import {
  compareRaces, createAtlas, displayDistance, displayTiming, displayedGrade, editionStatus, femaleOnly, gradeGroup, gradeGroups, gradeLabel, gradeTone,
  historicRelation, known, placedMonth, raceTiming, referenceOnly, relatedRaces, routeRaces, venueLabel, visibleRaces,
} from '../src/atlas/graph-data.ts'
import { buildMatrix, categories, categoryForRoute, categoryRaces, distanceColumn } from '../src/atlas/matrix-data.ts'

const catalog = rawCatalog as Catalog
const atlas = createAtlas(catalog)
const year = 2027
const basic = (id: string) => categoryRaces(atlas, categories.find(category => category.id === id)!, year)
const sample = atlas.editions.get('2027:jra-0026')!

describe('browse projections', () => {
  it('covers every edition in the 12 categories without duplicates in any view', () => {
    expect(categories).toHaveLength(12)
    expect(catalog.editions.filter(edition => !referenceOnly(edition)).length).toBeGreaterThanOrEqual(290)
    expect(catalog.races.filter(race => race.organizer === 'jra')).toHaveLength(210)
    expect(catalog.routes.filter(route => route.kind === 'basic')).toHaveLength(25)
    expect(catalog.connections.filter(edge => !/^theme-(os|local)-/.test(edge.routeId))).toHaveLength(96)
    expect(catalog.connections.filter(edge => !/^theme-(dg|os|local)-/.test(edge.routeId))).toHaveLength(79)
    const covered = new Set<string>()
    for (const category of categories) {
      const items = basic(category.id)
      const ids = items.map(item => item.id)
      expect(new Set(ids).size).toBe(ids.length)
      expect([...buildMatrix(items).cells.values()].flat().map(item => item.id).sort()).toEqual(ids.sort())
      for (const id of ids) covered.add(id)
    }
    expect(covered).toEqual(new Set(catalog.editions.map(edition => edition.raceId)))
    for (const route of catalog.routes.filter(route => route.kind === 'basic')) {
      for (const item of routeRaces(atlas, route, year)) {
        const category = categoryForRoute(route, item.edition)
        expect(category && basic(category.id).some(race => race.id === item.id)).toBe(true)
      }
    }
  })

  it('renders every theme in cell order and supports an empty matrix', () => {
    const themes = atlas.routes.filter(route => route.kind === 'thematic')
    expect(themes.length).toBeGreaterThanOrEqual(37)
    for (const route of themes) {
      const items = routeRaces(atlas, route, year)
      const matrix = buildMatrix(items)
      expect([...matrix.cells.values()].flat().map(item => item.id).sort()).toEqual(
        route.memberships.filter(member => member.year === year).map(member => member.raceId).sort(),
      )
      for (const [key, cell] of matrix.cells) {
        expect(cell).toEqual([...cell].sort(compareRaces))
        expect(cell.every(item => key === `${item.month ?? 13}:${distanceColumn(item.edition)}`)).toBe(true)
      }
    }
    expect(buildMatrix([]).cells.size).toBe(0)
  })

  it('applies filters to races while retaining reference columns', () => {
    const items = basic('adult-turf')
    const filtered = visibleRaces(items, new Set(['gi']), true)
    expect(filtered.length).toBeGreaterThan(0)
    expect(filtered.length).toBeLessThan(items.length)
    expect(filtered.every(item => gradeGroup(displayedGrade(item.edition)) === 'gi')).toBe(true)
    expect(buildMatrix(filtered, items).columns).toEqual(buildMatrix(items).columns)
    expect(visibleRaces(basic('juvenile-dirt'), new Set(gradeGroups.map(([id]) => id)), false, 'jra')).toEqual([])
  })

  it('projects archived values independently and prioritizes current information', () => {
    const layout = buildMatrix(basic('adult-turf'))
    const cup = layout.cells.get('12:middle')?.find(item => item.id === 'os-hk-cup')
    expect(cup?.date).toBeUndefined()
    const edition = cup!.edition
    expect(edition.date).toEqual({ state: 'pending' })
    expect(edition.distanceMeters).toEqual({ state: 'pending' })
    expect(edition.historicalReference?.year).toBe(2026)
    expect(displayTiming(edition)).toBe('(12/13)')
    expect(displayedGrade(edition)).toBe('GI')
    expect(visibleRaces([cup!], new Set(['gi']), true, 'all', '', false)).toEqual([])
    expect(visibleRaces([cup!], new Set(['gi']), false)).toEqual([])
    const published: RaceEdition = { ...edition, publicationStatus: 'provisional',
      date: { state: 'known', value: '2027-11-28' }, distanceMeters: { state: 'known', value: 2400 },
      grade: { state: 'known', value: 'GII' } }
    expect(referenceOnly(published)).toBe(false)
    expect(displayTiming(published)).toBe('11月28日')
    expect(distanceColumn(published)).toBe('extended')
    expect(displayedGrade(published)).toBe('GII')
  })

  it('places reviewed reference values while keeping the four current fields separate', () => {
    const edition = atlas.editions.get('2027:jra-0191')!
    expect(edition.date.state).toBe('pending')
    expect(placedMonth(edition)).toBe(10)
    expect(distanceColumn(edition)).toBe('middle')
    expect(displayTiming(edition)).toBe('(10/18)')
    expect(venueLabel(edition)).toBe('(東京)')
    expect(displayDistance(edition)).toBe('(ダート)(2,100m)')
    const current: RaceEdition = { ...edition, scheduledMonth: 10, surface: { state: 'known', value: 'turf' } }
    expect(displayTiming(current)).toBe('10月 (10/18)')
    expect(displayTiming({ ...current, scheduledMonth: 11 })).toBe('11月（日未確定）')
    expect(displayDistance(current)).toBe('芝(2,100m)')
    expect(displayDistance({ ...current, distanceMeters: { state: 'known', value: 1800 } })).toBe('芝1,800m')
  })

  it('places all 14 Breeders’ Cup editions in the confirmed meeting month with reference distances', () => {
    const editions = catalog.editions.filter(edition => edition.raceId.startsWith('os-us-bc-'))
    expect(editions).toHaveLength(14)
    for (const edition of editions) {
      expect(placedMonth(edition)).toBe(10)
      expect(displayTiming(edition)).toBe('10/29–30')
      expect(venueLabel(edition)).toBe('ベルモントパーク')
      expect(edition.date.state).toBe('pending')
      expect(edition.distanceMeters.state).toBe('pending')
      expect(distanceColumn(edition)).not.toBe('unknown')
    }
    expect(displayTiming({ ...editions[0], date: { state: 'known', value: '2027-10-30' } })).toBe('10月30日')
  })

  it('uses current or reference sex conditions without changing memberships', () => {
    for (const category of categories.filter(item => item.sexScope === 'mixed')) {
      const { id } = category
      const all = categoryRaces(atlas, { ...category, sexScope: undefined }, year)
      const isFemaleOnly = ({ edition }: typeof all[number]) => femaleOnly(edition.sexes, edition.historicalReference)
      expect(basic(id).map(item => item.id)).toEqual(all.filter(item => !isFemaleOnly(item)).map(item => item.id))
      const fillies = basic(`${id}-female`)
      expect(fillies.map(item => item.id).sort()).toEqual(all.filter(item =>
        isFemaleOnly(item) || atlas.routes.some(route =>
          route.kind === 'basic' && route.criteria.sexes?.join() === 'female' &&
          categoryForRoute(route, item.edition)?.id === `${id}-female` &&
          route.memberships.some(member => member.year === year && member.raceId === item.id),
        ),
      ).map(item => item.id).sort())
    }
    expect(atlas.editions.get('2027:jra-0192')?.sexes).toEqual({ state: 'pending' })
    expect(basic('adult-turf').some(item => item.id === 'jra-0192')).toBe(false)
    expect(basic('adult-turf-female').some(item => item.id === 'jra-0192')).toBe(true)
    expect(femaleOnly({ state: 'known', value: ['female'] })).toBe(true)
    expect(femaleOnly({ state: 'known', value: ['male', 'female'] })).toBe(false)
    expect(femaleOnly({ state: 'pending' })).toBe(false)
  })
})

describe('matrix axes and display', () => {
  it.each([
    [999, 'under'], [1000, 'sprint'], [1399, 'sprint'], [1400, 'sprint'],
    [1499, 'sprint'], [1500, 'mile'], [1599, 'mile'], [1799, 'mile'],
    [1800, 'middle'], [2199, 'middle'], [2200, 'extended'], [2599, 'extended'], [2600, 'long'], [4000, 'long'],
  ])('maps actual %i m to %s', (value, column) => {
    expect(distanceColumn({ ...sample, distanceMeters: { state: 'known', value } })).toBe(column)
  })

  it('preserves known months, slots unscheduled editions separately and dedicates a jump column', () => {
    const item = basic('three-turf').find(entry => entry.id === sample.raceId)!
    const make = (id: string, month?: number) => ({
      ...item, id, date: undefined, month, edition: {
        ...sample, date: { state: 'pending' }, scheduledMonth: month, distanceMeters: { state: 'unknown' },
      } satisfies RaceEdition,
    })
    const matrix = buildMatrix([make('period-only', 3), item, make('unplaced')])
    expect(matrix.months).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
    expect(matrix.cells.get('3:unknown')?.map(race => race.id)).toEqual(['period-only'])
    expect(matrix.cells.get('13:unknown')?.map(race => race.id)).toEqual(['unplaced'])
    expect(raceTiming(undefined, 3)).toBe('3月（日未確定）')
    expect(editionStatus(make('unplaced').edition)).toBe('開催条件の一部が未確定')
    expect(buildMatrix(basic('jump')).columns.map(column => column.id)).toContain('jump')
    expect(distanceColumn({ ...sample, surface: { state: 'known', value: 'jump' } })).toBe('jump')
  })

  it('keeps grades distinct from filters and recognizes pending labels', () => {
    expect(gradeLabel('J.GII')).toBe('J・GⅡ')
    expect(gradeGroup('J・GⅡ')).toBe('jump')
    expect(gradeTone('J・GⅡ')).toBe('gii')
    expect(gradeTone('JpnI')).toBe('gi')
    expect(gradeTone(undefined)).toBe('other')
  })

  it('uses grade families and hosting organizations independently on the combined dirt map', () => {
    const items = basic('adult-dirt')
    const grades = new Set(gradeGroups.map(([id]) => id))
    const central = visibleRaces(items, grades, true, 'jra')
    const local = visibleRaces(items, grades, true, 'local')
    expect(central.every(item => item.race.organizer === 'jra')).toBe(true)
    expect(local.every(item => item.race.organizer === 'local')).toBe(true)
    const overseas = visibleRaces(items, grades, true, 'overseas')
    expect(central.length + local.length + overseas.length).toBe(items.length)
    expect(visibleRaces(items, grades, true, 'overseas', 'SA').map(item => item.id)).toContain('os-sa-cup')
    expect(visibleRaces(items, grades, true, 'overseas', 'SA').every(item => item.race.country === 'SA')).toBe(true)
    expect(gradeLabel('JpnI')).toBe('JpnⅠ')
    expect(gradeTone('JpnI')).toBe(gradeTone('GI'))
    expect(gradeTone('JpnII')).toBe(gradeTone('GII'))
    expect(gradeTone('JpnIII')).toBe(gradeTone('GIII'))
    expect(visibleRaces(local, new Set(['gi']), true).map(item => known(item.edition.grade))).toContain('JpnI')
    expect(local.find(item => item.id === 'nar-0046')?.edition.grade).toEqual({ state: 'known', value: 'GI' })
    expect(local.find(item => item.id === 'nar-0040')?.edition.grade).toEqual({ state: 'known', value: 'JpnI' })
    expect(basic('adult-dirt-female').some(item => item.id === 'nar-0002')).toBe(true)
    expect(local.some(item => femaleOnly(item.edition.sexes))).toBe(false)
  })

  it('keeps overseas female-only races and unknown dates in the appropriate sections', () => {
    expect(basic('three-dirt').some(item => item.id === 'os-us-oaks')).toBe(false)
    expect(basic('three-dirt-female').some(item => item.id === 'os-us-oaks')).toBe(true)
    const turf = basic('adult-turf')
    const layout = buildMatrix(turf)
    expect(layout.cells.get('10:extended')?.some(item => item.id === 'os-us-bc-turf')).toBe(true)
    expect(turf.find(item => item.id === 'os-ae-sheema')?.edition.distanceOrigin?.basis).toBe('official')
    expect(basic('three-dirt').find(item => item.id === 'os-us-kentucky')?.edition.distanceOrigin?.basis).toBe('converted')
  })
})

describe('race relations', () => {
  it('groups verified relations by endpoint and distinguishes direction', () => {
    const next = relatedRaces(atlas, 'jra-0026', year).next.find(item => item.id === 'jra-0047')
    const previous = relatedRaces(atlas, 'jra-0047', year).previous.find(item => item.id === 'jra-0026')
    expect(next?.relations.map(edge => edge.kind).sort()).toEqual(['officialTrial', 'priorityEntry'])
    expect(previous?.relations).toEqual(next?.relations)
    expect(relatedRaces(atlas, 'jra-0047', 2026)).toEqual({ previous: [], next: [] })
    expect(relatedRaces(atlas, 'jra-0047', year).next.some(race => race.id === 'jra-0026')).toBe(false)
  })

  it('includes candidates outside the current view and identifies earlier source years', () => {
    const twoRoutes = atlas.connections.find(edge => edge.toRaceId === 'jra-0140' && historicRelation(edge))!
    const candidate = relatedRaces(atlas, twoRoutes.fromRaceId, year).next.find(item => item.id === 'jra-0140')
    expect(candidate?.relations).toContain(twoRoutes)
    const theme = atlas.routes.find(route => route.id === 'theme-classic')!
    expect(routeRaces(atlas, theme, year).some(race => race.id === 'jra-0140')).toBe(false)
    expect(relatedRaces(atlas, 'jra-0204', year)).toEqual({ previous: [], next: [] })
    const draft = { ...atlas, connections: [{ ...twoRoutes, verificationStatus: 'unverified' } as const] }
    expect(relatedRaces(draft, 'jra-0140', year).previous).toEqual([])
  })
})

