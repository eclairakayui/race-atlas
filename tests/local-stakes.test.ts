import { describe, expect, it } from 'vitest'
import rawCatalog from '../data/catalog.json'
import type { Catalog, LocalRegion } from '../src/domain/catalog.ts'
import { cardGradeLabel, createAtlas, editionGradeGroup, referenceOnly, relatedRaces } from '../src/atlas/graph-data.ts'
import { includesLocalRace, localRegions } from '../src/atlas/local-stakes.ts'
import { categories, categoryRaces, distanceColumn } from '../src/atlas/matrix-data.ts'

const atlas = createAtlas(rawCatalog as Catalog)
const races = (categoryId: string) => categoryRaces(atlas, categories.find(category => category.id === categoryId)!, 2027)
const allDistricts = new Set<LocalRegion>(localRegions.map(([id]) => id))

describe('independent local stakes', () => {
  it('applies the independent stakes toggle to local racing only', () => {
    const adult = races('adult-dirt')
    const grade = adult.filter(item => includesLocalRace(item, false, allDistricts))
    expect(adult.filter(item => includesLocalRace(item, true, allDistricts))).toEqual(adult)
    expect(adult.length).toBeGreaterThan(grade.length)
    expect(grade.some(item => item.race.organizer === 'local')).toBe(true)
    expect(grade.every(item => !item.edition.localStakes)).toBe(true)
    const subset = adult.filter(item => includesLocalRace(item, true, new Set(['nankan', 'kochi'])))
    expect(new Set(subset.flatMap(item => item.edition.localStakes ? [item.edition.localStakes.region] : [])))
      .toEqual(new Set(['nankan', 'kochi']))
    const otherHosts = adult.filter(item => item.race.organizer !== 'local')
    expect(adult.filter(item => includesLocalRace(item, false, new Set()))).toEqual(otherHosts)
    expect(new Set([...atlas.editions.values()].flatMap(edition => edition.localStakes ? [edition.localStakes.region] : [])))
      .toEqual(allDistricts)
  })

  it('keeps the entire catalog and makes all 274 independent stakes eligible across the basic categories', () => {
    expect(atlas.races.size).toBe(614)
    expect(atlas.connections).toHaveLength(152)
    const localItems = categories.flatMap(category => races(category.id)).filter(item => item.edition.localStakes)
    expect(new Set(localItems.map(item => item.id)).size).toBe(274)
    expect(localItems.every(item => includesLocalRace(item, true, allDistricts) &&
      !includesLocalRace(item, false, allDistricts) && item.membership.classification?.role === 'participant')).toBe(true)
  })

  it('displays the independent grade and puts the reference 820m race in the sprint column', () => {
    const sprint = atlas.editions.get('2027:local-0042')!
    expect(referenceOnly(sprint)).toBe(true)
    expect(sprint.distanceMeters.state).toBe('pending')
    expect(sprint.historicalReference).toMatchObject({ year: 2026, distanceMeters: 820 })
    expect(distanceColumn(sprint)).toBe('sprint')
    expect(cardGradeLabel(sprint)).toMatch(/^\(重賞/)
    expect(editionGradeGroup(sprint)).toBe('local-stakes')
    expect(races('adult-dirt').some(race => race.id === 'local-0132')).toBe(false)
    expect(races('adult-dirt-female').some(race => race.id === 'local-0132')).toBe(true)
    const turf = [...atlas.editions.values()].filter(edition => edition.localStakes && edition.historicalReference?.surface === 'turf')
    expect(turf).toHaveLength(7)
    expect(turf.every(edition => edition.localStakes?.region === 'iwate')).toBe(true)
  })

  it('exposes documented connections and their evidence years', () => {
    const rel = relatedRaces(atlas, 'local-0136', 2027)
    expect(rel.next.some(item => item.race.name === '黒船賞' &&
      item.relations.some(edge => edge.kind === 'priorityEntry' && edge.sourceYears?.includes(2026)))).toBe(true)
    expect(atlas.routes.find(route => route.id === 'theme-local-saga-classic')?.memberships).toHaveLength(3)
    expect(atlas.connections.some(edge => edge.kind === 'selectionReference' && edge.routeId === 'theme-local-jbc')).toBe(true)
  })
})
