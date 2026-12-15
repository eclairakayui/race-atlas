import Ajv2020 from 'ajv/dist/2020.js'
import addFormats from 'ajv-formats'
import schema from '../../schemas/catalog.schema.json' with { type: 'json' }
import type { AgeCondition, Catalog, RaceEdition, Route } from './catalog.ts'

export interface ValidationIssue {
  path: string
  message: string
}

export type ValidationResult =
  | { ok: true; catalog: Catalog }
  | { ok: false; issues: ValidationIssue[] }

const ajv = new Ajv2020({ allErrors: true })
addFormats(ajv)
const validateShape = ajv.compile<Catalog>(schema)

const editionKey = (year: number, raceId: string) => `${year}:${raceId}`

function conflictsWithCriteria(route: Route, edition: RaceEdition) {
  const { age, sexes, surface } = route.criteria
  if (surface && edition.surface.state === 'known' && edition.surface.value !== surface) return true
  if (age && edition.age.state === 'known') {
    const actual = edition.age.value
    if (actual.min > (age.max ?? Infinity) || age.min > (actual.max ?? Infinity)) return true
    if (route.kind === 'basic' && age.min === age.max && actual.max !== age.max) return true
    if (route.kind === 'basic' && age.min === 3 && age.max === undefined && actual.max === 3) return true
  }
  if (sexes && edition.sexes.state === 'known') {
    if (route.kind === 'basic' && sexes.length === 1) {
      return edition.sexes.value.length !== 1 || edition.sexes.value[0] !== sexes[0]
    }
    return !edition.sexes.value.some(sex => sexes.includes(sex))
  }
  return false
}

export function validateCatalog(input: unknown): ValidationResult {
  if (!validateShape(input)) {
    return {
      ok: false,
      issues: (validateShape.errors ?? []).map(({ instancePath, keyword, params, message }) => {
        const property: string | undefined = keyword === 'required'
          ? params.missingProperty
          : params.additionalProperty
        const path = property === undefined
          ? instancePath || '/'
          : `${instancePath}/${property.replaceAll('~', '~0').replaceAll('/', '~1')}`
        return { path, message: message ?? 'Invalid value' }
      }),
    }
  }

  const issues = validateRelationships(input)
  return issues.length ? { ok: false, issues } : { ok: true, catalog: input }
}

function validateRelationships(catalog: Catalog): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const report = (path: string, message: string) => issues.push({ path, message })

  function addUnique(keys: Set<string>, key: string, path: string) {
    if (keys.has(key)) report(path, `Duplicate key: ${key}`)
    keys.add(key)
  }

  function checkAge(age: AgeCondition, path: string) {
    if (age.max !== undefined && age.min > age.max) {
      report(path, 'Minimum age must not exceed maximum age')
    }
  }

  const raceIds = new Set<string>()
  const localIds = new Set(catalog.races.filter(race => race.organizer === 'local').map(race => race.id))
  catalog.races.forEach((race, index) => {
    addUnique(raceIds, race.id, `/races/${index}/id`)
  })

  const editions = new Set<string>()
  const editionByKey = new Map<string, RaceEdition>()
  catalog.editions.forEach((edition, index) => {
    const path = `/editions/${index}`
    addUnique(editions, editionKey(edition.year, edition.raceId), path)
    editionByKey.set(editionKey(edition.year, edition.raceId), edition)
    if (!raceIds.has(edition.raceId)) report(`${path}/raceId`, 'Race does not exist')
    if (edition.date.state === 'known' && Number(edition.date.value.slice(0, 4)) !== edition.year) {
      report(`${path}/date/value`, 'Date must fall within the edition year')
    }
    if (edition.scheduledMonth && edition.date.state === 'known'
      && Number(edition.date.value.slice(5, 7)) !== edition.scheduledMonth) {
      report(`${path}/scheduledMonth`, 'Scheduled month must match the known date')
    }
    const meeting = edition.meetingDates
    if (meeting) {
      if (meeting.start > meeting.end || [meeting.start, meeting.end].some(date => Number(date.slice(0, 4)) !== edition.year)) {
        report(`${path}/meetingDates`, 'Meeting dates must be ordered within the edition year')
      }
      if (edition.date.state === 'known' && (edition.date.value < meeting.start || edition.date.value > meeting.end)) {
        report(`${path}/date`, 'Race date must fall within the meeting')
      }
      if (edition.scheduledMonth && Number(meeting.start.slice(5, 7)) !== edition.scheduledMonth) {
        report(`${path}/scheduledMonth`, 'Scheduled month must match the start of the meeting')
      }
      if (edition.publicationStatus === 'pending') report(`${path}/meetingDates`, 'Meeting dates require a published edition')
    }
    if (edition.age.state === 'known') checkAge(edition.age.value, `${path}/age/value`)
    if (edition.historicalReference) {
      const reference = edition.historicalReference
      if (reference.year >= edition.year) report(`${path}/historicalReference/year`, 'Reference year must precede edition year')
      if (reference.date && (Number(reference.date.slice(0, 4)) !== reference.year ||
        (reference.month !== undefined && Number(reference.date.slice(5, 7)) !== reference.month))) {
        report(`${path}/historicalReference/date`, 'Reference date must match its year and month')
      }
      if (reference.age) checkAge(reference.age, `${path}/historicalReference/age`)
      if (edition.publicationStatus === 'pending' && (edition.date.state === 'known' || edition.scheduledMonth !== undefined)) {
        report(`${path}/publicationStatus`, 'A published date or month requires a published edition')
      }
    }
    if (edition.localStakes) {
      if (!localIds.has(edition.raceId)) report(`${path}/localStakes`, 'Local stakes must have a local organizer')
      for (const grade of [edition.grade.state === 'known' ? edition.grade.value : undefined, edition.historicalReference?.grade]) {
        if (grade && /^(?:Jpn|G)(?:I|II|III)$/i.test(grade.normalize('NFKC'))) {
          report(`${path}/localStakes`, 'Local stakes grade must use the regional classification')
        }
      }
    }
    const fields = [
      edition.date, edition.venue, edition.grade, edition.surface, edition.distanceMeters,
      edition.age, edition.sexes, edition.weight, edition.eligibility,
    ]
    const hasPublishedInformation = edition.publicationStatus !== 'pending'
      || edition.scheduledMonth !== undefined || meeting !== undefined
      || edition.officialName !== undefined
      || edition.gradeReview !== undefined
      || fields.some(field => field.state === 'known')
    if (hasPublishedInformation && edition.sourceUrls.length === 0) {
      report(`${path}/sourceUrls`, 'Published editions and known values require a source URL')
    }
  })

  const routesById = new Map<string, { parentId: string | null; index: number }>()
  const membershipsByRoute = new Map<string, Set<string>>()
  const basicPrimary = new Set<string>()
  const basicMemberships = new Set<string>()
  catalog.routes.forEach((route, index) => {
    const path = `/routes/${index}`
    if (routesById.has(route.id)) report(`${path}/id`, `Duplicate key: ${route.id}`)
    routesById.set(route.id, { parentId: route.parentId, index })
    if (route.criteria.age) checkAge(route.criteria.age, `${path}/criteria/age`)
    const seriesYears = new Set<string>()
    route.seriesStatus?.forEach((entry, i) => {
      addUnique(seriesYears, String(entry.year), `${path}/seriesStatus/${i}`)
      if (entry.status === 'pending' && route.memberships.some(member => member.year === entry.year)) {
        report(`${path}/seriesStatus/${i}`, 'Pending series cannot have published members')
      }
    })

    const members = new Set<string>()
    membershipsByRoute.set(route.id, members)
    route.memberships.forEach((member, memberIndex) => {
      const memberPath = `${path}/memberships/${memberIndex}`
      const key = editionKey(member.year, member.raceId)
      addUnique(members, key, memberPath)
      const edition = editionByKey.get(key)
      if (!edition) report(memberPath, 'Race edition does not exist for this year')
      if (edition && conflictsWithCriteria(route, edition)) report(memberPath, 'Race edition contradicts route criteria')
      const classification = member.classification
      if (route.kind && !classification) report(memberPath, 'Typed routes require membership classification')
      if (classification?.status === 'provisional' &&
          (classification.sourceYear === undefined || classification.sourceYear >= member.year)) {
        report(memberPath, 'Provisional memberships require an earlier evidence year')
      }
      if (route.kind === 'thematic' && classification?.standing === 'primary') {
        report(memberPath, 'Primary membership belongs to a basic route')
      }
      if (route.kind === 'basic') {
        basicMemberships.add(key)
        if (classification?.standing === 'primary') addUnique(basicPrimary, key, memberPath)
      }
    })
  })
  const held = new Set<string>()
  catalog.routeClassificationHolds?.forEach((entry, index) => {
    const path = `/routeClassificationHolds/${index}`
    const key = editionKey(entry.year, entry.raceId)
    addUnique(held, key, path)
    if (!editions.has(key)) report(path, 'Held edition does not exist')
    if (basicMemberships.has(key)) report(path, 'A held edition already has a basic membership')
  })

  catalog.routes.forEach((route, index) => {
    if (route.parentId !== null && !routesById.has(route.parentId)) {
      report(`/routes/${index}/parentId`, 'Parent route does not exist')
    }
  })

  const checkedRoutes = new Set<string>()
  for (const routeId of routesById.keys()) {
    const ancestors = new Set<string>()
    let currentId: string | null = routeId
    while (currentId !== null && !checkedRoutes.has(currentId)) {
      const route = routesById.get(currentId)
      if (!route) break
      if (ancestors.has(currentId)) {
        report(`/routes/${route.index}/parentId`, 'Parent routes must be acyclic')
        break
      }
      ancestors.add(currentId)
      currentId = route.parentId
    }
    ancestors.forEach(id => checkedRoutes.add(id))
  }

  const connectionKeys = new Set<string>()
  catalog.connections.forEach((connection, index) => {
    const path = `/connections/${index}`
    const { year, fromRaceId, toRaceId, routeId, kind } = connection
    addUnique(connectionKeys, [year, routeId, fromRaceId, toRaceId, kind].join(':'), path)
    const from = editionKey(year, fromRaceId)
    const to = editionKey(year, toRaceId)
    const members = membershipsByRoute.get(routeId)

    if (fromRaceId === toRaceId) report(`${path}/toRaceId`, 'A race cannot connect to itself')
    if (!editions.has(from)) report(`${path}/fromRaceId`, 'Source race edition does not exist for this year')
    if (!editions.has(to)) report(`${path}/toRaceId`, 'Target race edition does not exist for this year')
    const fromDate = editionByKey.get(from)?.date
    const toDate = editionByKey.get(to)?.date
    if (fromDate?.state === 'known' && toDate?.state === 'known' && fromDate.value >= toDate.value) {
      report(path, 'Source race must run before target race')
    }
    if (!members) {
      report(`${path}/routeId`, 'Route does not exist')
    } else {
      if (!members.has(from)) report(`${path}/fromRaceId`, 'Source edition is not a member of the route')
      if (kind !== 'routeSwitch' && kind !== 'overseasCampaign' && !members.has(to)) {
        report(`${path}/toRaceId`, 'Target edition is not a member of the route')
      }
    }
    if (connection.verificationStatus === 'verified' && connection.sourceUrls.length === 0) {
      report(`${path}/sourceUrls`, 'Verified connections require a source URL')
    }
  })

  return issues
}
