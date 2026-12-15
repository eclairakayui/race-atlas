import type { Catalog } from '../../src/domain/catalog.ts'

// テスト専用の架空データ。競走名、日付、出典は実在の開催情報を表さない。
export function fictionalCatalog(): Catalog {
  return {
    schemaVersion: 1,
    races: [
      { id: 'fictional-a', name: '架空競走甲', shortName: '甲', aliases: [], organizer: 'jra', country: 'JP' },
      { id: 'fictional-b', name: '架空競走乙', shortName: '乙', aliases: [], organizer: 'jra', country: 'JP' },
    ],
    editions: [
      {
        raceId: 'fictional-a',
        year: 2027,
        date: { state: 'known', value: '2027-04-01' },
        venue: { state: 'known', value: '架空競馬場' },
        grade: { state: 'unknown' },
        surface: { state: 'known', value: 'turf' },
        distanceMeters: { state: 'known', value: 1600 },
        age: { state: 'known', value: { min: 3, max: 3 } },
        sexes: { state: 'known', value: ['female', 'male', 'gelding'] },
        weight: { state: 'pending' },
        eligibility: { state: 'notApplicable' },
        publicationStatus: 'confirmed',
        sourceUrls: ['https://example.invalid/edition'],
      },
      {
        raceId: 'fictional-b',
        year: 2027,
        date: { state: 'pending' },
        venue: { state: 'pending' },
        grade: { state: 'pending' },
        surface: { state: 'pending' },
        distanceMeters: { state: 'pending' },
        age: { state: 'pending' },
        sexes: { state: 'pending' },
        weight: { state: 'pending' },
        eligibility: { state: 'pending' },
        publicationStatus: 'pending',
        sourceUrls: [],
      },
    ],
    routes: [
      {
        id: 'fictional-route',
        name: '架空路線',
        parentId: null,
        criteria: { age: { min: 3 }, sexes: null, surface: 'turf', distanceCategory: 'mile' },
        description: '検証用',
        memberships: [{ year: 2027, raceId: 'fictional-a' }, { year: 2027, raceId: 'fictional-b' }],
      },
    ],
    connections: [
      {
        fromRaceId: 'fictional-a',
        toRaceId: 'fictional-b',
        year: 2027,
        routeId: 'fictional-route',
        kind: 'majorRotation',
        evidence: 'テスト用の架空の根拠',
        sourceUrls: ['https://example.invalid/connection'],
        verificationStatus: 'verified',
      },
    ],
  }
}
