import { describe, expect, it } from 'vitest'
import rawCatalog from '../data/catalog.json'
import type { Catalog } from '../src/domain/catalog.ts'
import { createAtlas } from '../src/atlas/graph-data.ts'
import { normalizeRaceName, raceSearchIndex, searchRaces } from '../src/atlas/race-search.ts'
import { clearViewParams, readView, shareView } from '../src/atlas/view-settings.ts'

const catalog = rawCatalog as Catalog
const atlas = createAtlas(catalog)
const root = 'https://example.test/race-atlas/'

describe('race search', () => {
  it('indexes all editions and matches official names, abbreviations, partial names and local names', () => {
    const index = raceSearchIndex(atlas, 2027)
    expect(index).toHaveLength(614)
    for (const query of ['東京優駿（日本ダービー）', '日本ダービー', '東京優駿']) {
      expect(searchRaces(index, query)[0].race.id).toBe('jra-0064')
    }
    expect(searchRaces(index, 'ＰＲＩＸ　ｖｅｒｍｅｉｌｌｅ')[0].race.id).toBe('os-fr-vermeille')
    expect(searchRaces(index, '高坂賞')[0].race.id).toBe('local-0136')
    expect(searchRaces(index, '　　')).toEqual([])
    expect(normalizeRaceName('天皇賞（秋）')).toBe(normalizeRaceName('天皇賞(秋)'))
  })

  it('reads former names from the existing catalog model', () => {
    const original = catalog.races.find(race => race.id === 'nar-0033')!
    const alternate = createAtlas({ ...catalog, races: [{ ...original, formerNames: ['テスト専用旧名称'] }] })
    expect(searchRaces(raceSearchIndex(alternate, 2027), 'テスト専用旧名称')[0].race.id).toBe(original.id)
  })
})

describe('saved and shared settings', () => {
  const stored = JSON.stringify({ version: 1, kind: 'thematic', themeId: 'theme-dg-classic', host: 'local',
    overseasScope: 'all', showLocalStakes: true, districts: ['iwate'], grades: ['gi', 'jump'], showReference: false })

  it('defaults only OP and L to hidden and respects saved and URL grade selection', () => {
    expect(readView(atlas, null, new URL(root)).view).toMatchObject({
      grades: ['gi', 'gii', 'giii', 'jump', 'local-stakes', 'other'], showLocalStakes: false, overseasScope: 'major',
    })
    const previous = JSON.stringify({ version: 1, grades: ['listed', 'op'] })
    expect(readView(atlas, previous, new URL(root)).view.grades).toEqual(['listed', 'op'])
    expect(readView(atlas, previous, new URL('?grades=op', root)).view.grades).toEqual(['op'])
  })

  it('restores settings and applies only valid URL parameters over them', () => {
    expect(readView(atlas, stored, new URL(root)).view).toMatchObject({
      kind: 'thematic', themeId: 'theme-dg-classic', host: 'local', grades: ['gi', 'jump'],
      districts: ['iwate'], overseasScope: 'all', showLocalStakes: true, showReference: false,
    })
    const url = new URL('?category=adult-turf&host=overseas&country=FR&grades=&local=0&year=bad&race=unknown', root)
    expect(readView(atlas, stored, url)).toMatchObject({
      view: { year: 2027, kind: 'basic', categoryId: 'adult-turf', host: 'overseas', country: 'FR',
        grades: [], districts: ['iwate'], showLocalStakes: false, showReference: false },
    })
    expect(readView(atlas, stored, url).raceId).toBeUndefined()
    expect(readView(atlas, stored, new URL('?theme=bad&host=bad&districts=bad', root)).view.themeId).toBe('theme-dg-classic')
  })

  it('recovers from broken storage and directly opens a hidden or filtered race', () => {
    for (const invalid of ['{bad', 'null', JSON.stringify({ version: 0, host: 'local' })]) {
      expect(readView(atlas, invalid, new URL(root)).view).toMatchObject({ categoryId: 'adult-turf', host: 'all', showLocalStakes: false })
    }
    expect(readView(atlas, stored, new URL('?race=local-0136', root))).toMatchObject({
      raceId: 'local-0136', view: { kind: 'basic', categoryId: 'adult-dirt', host: 'local' },
    })
  })

  it('round-trips an exact view, including empty selections, under the static site path', () => {
    const initial = readView(atlas, null, new URL(root)).view
    const view = { ...initial, kind: 'thematic' as const, themeId: 'theme-dg-classic', districts: [], grades: [] }
    const shared = new URL(shareView(new URL('?tracking=abc#note', root), view, 'nar-0033'))
    expect(shared.pathname).toBe('/race-atlas/')
    expect(shared.searchParams.get('tracking')).toBe('abc')
    expect(shared.searchParams.get('theme')).toBe('theme-dg-classic')
    expect(readView(atlas, stored, shared)).toMatchObject({ raceId: 'nar-0033', view: { ...view } })
    expect(clearViewParams(shared).href).toBe(`${root}?tracking=abc#note`)
  })
})
