export type RaceId = string
export type RouteId = string

export type Field<T> =
  | { state: 'known'; value: T }
  | { state: 'pending' | 'unknown' | 'notApplicable' }

export type Surface = 'turf' | 'dirt' | 'jump'
export type Sex = 'female' | 'male' | 'gelding'
export type DistanceCategory = 'sprint' | 'mile' | 'middle' | 'long'
export type LocalRegion = 'hokkaido' | 'iwate' | 'nankan' | 'kanazawa' | 'tokai' | 'hyogo' | 'kochi' | 'saga'

export interface AgeCondition {
  min: number
  max?: number
}

export interface Race {
  id: RaceId
  name: string
  shortName: string
  aliases: string[]
  formerNames?: string[]
  overseas?: { localName: string; selectionReason: string }
  organizer: 'jra' | 'local' | 'overseas'
  country: string
}

export interface RaceEdition {
  raceId: RaceId
  year: number
  officialName?: string
  organizerName?: string
  localStakes?: {
    region: LocalRegion
    exchange?: string
    firstPrizeYen?: number
    series?: string[]
  }
  date: Field<string>
  scheduledMonth?: number
  meetingDates?: { start: string; end: string }
  historicalReference?: {
    year: number
    month?: number
    date?: string
    organizerName?: string
    venue?: string
    grade?: string
    surface?: Surface
    distanceMeters?: number
    age?: AgeCondition
    sexes?: Sex[]
    note?: string
    eligibility?: string
    exchange?: string
    weight?: string
    firstPrizeYen?: number
    series?: string[]
    sourceUrls: string[]
  }
  venue: Field<string>
  grade: Field<string>
  gradeReview?: { requestedGrade: string; status: 'pending' }
  gradeProvisional?: boolean
  gradeJurisdiction?: 'international' | 'domestic' | 'unconfirmed'
  surface: Field<Surface>
  distanceMeters: Field<number>
  distanceOrigin?: { label: string; unit: 'm' | 'yd' | 'mi' | 'f'; value: number; basis: 'official' | 'converted' }
  age: Field<AgeCondition>
  sexes: Field<Sex[]>
  weight: Field<string>
  eligibility: Field<string>
  publicationStatus: 'pending' | 'provisional' | 'confirmed'
  sourceUrls: string[]
}

export interface Route {
  id: RouteId
  name: string
  kind?: 'basic' | 'thematic'
  parentId: RouteId | null
  criteria: {
    age: AgeCondition | null
    sexes: Sex[] | null
    surface: Surface | null
    distanceCategory: DistanceCategory | null
  }
  description: string
  memberships: RouteMembership[]
  seriesStatus?: { year: number; status: 'confirmed' | 'partial' | 'pending'; reason: string; sourceUrls: string[] }[]
}

export interface RouteMembership {
  year: number
  raceId: RaceId
  classification?: {
    standing: 'primary' | 'secondary'
    method: 'automatic' | 'manual'
    status: 'confirmed' | 'provisional'
    reason: string
    sourceUrls: string[]
    sourceYear?: number
    role: 'participant' | 'prep' | 'target'
    season?: 'spring' | 'summer' | 'autumn' | 'winter'
  }
}

export type ConnectionKind =
  | 'officialTrial'
  | 'priorityEntry'
  | 'selectionReference'
  | 'majorRotation'
  | 'otherRotation'
  | 'routeSwitch'
  | 'overseasCampaign'

export interface Connection {
  fromRaceId: RaceId
  toRaceId: RaceId
  year: number
  routeId: RouteId
  kind: ConnectionKind
  evidence: string
  sourceUrls: string[]
  sourceYears?: number[]
  entryConditions?: { scope: 'eligible' | 'local' | 'central'; maxFinish?: number; topEligible?: number; details: string }[]
  verificationStatus: 'unverified' | 'verified'
}

export interface Catalog {
  $schema?: string
  schemaVersion: 1
  races: Race[]
  editions: RaceEdition[]
  routes: Route[]
  connections: Connection[]
  routeClassificationHolds?: { year: number; raceId: RaceId; reason: string }[]
}
