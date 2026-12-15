import { CalendarClock, Info, ShieldQuestionMark } from 'lucide-react'
import type { RaceEdition } from '../domain/catalog.ts'
import { referenceOnly } from './graph-data.ts'

const statusIcons = {
  conditions: { Icon: Info, label: '条件未確定' },
  fixture: { Icon: CalendarClock, label: '当年度開催未確認' },
  grade: { Icon: ShieldQuestionMark, label: '格付け暫定・審査待ち' },
}

export function cardStatuses(edition: RaceEdition) {
  const states: { kind: keyof typeof statusIcons; label: string }[] = []
  const unresolved = [edition.date, edition.venue, edition.surface, edition.distanceMeters, edition.age,
    edition.sexes, edition.weight, edition.eligibility].some(field => field.state === 'pending' || field.state === 'unknown')
  const gradePending = edition.gradeReview || edition.gradeProvisional
  if (referenceOnly(edition)) states.push({ kind: 'fixture', label: `${edition.year}年開催未確認` })
  else if (unresolved || (!gradePending && (edition.publicationStatus !== 'confirmed' ||
    edition.grade.state === 'pending' || edition.grade.state === 'unknown'))) {
    states.push({ kind: 'conditions', label: statusIcons.conditions.label })
  }
  if (gradePending) states.push({
    kind: 'grade',
    label: edition.gradeReview && edition.gradeProvisional ? statusIcons.grade.label
      : edition.gradeReview ? '格付け審査待ち' : '格付け暫定',
  })
  return states
}

export function StatusLegend() {
  return (
    <details className="status-legend">
      <summary>開催情報の凡例</summary>
      <StatusLegendItems />
    </details>
  )
}

export function StatusLegendItems() {
  return (
    <ul className="status-legend-items">
      {Object.entries(statusIcons).map(([kind, { Icon, label }]) => (
        <li key={kind}><span className={`status-icon status-${kind}`}><Icon size={14} aria-hidden /></span>{label}</li>
      ))}
      <li>括弧付きの開催情報・格付けは過年度の参考値</li>
      <li><span className="overseas-key" aria-hidden />紫枠は海外競走</li>
    </ul>
  )
}

export function CardStatusIcons({ states }: { states: ReturnType<typeof cardStatuses> }) {
  return (
    <span className="status-icons" aria-hidden="true">
      {states.map(({ kind, label }) => {
        const { Icon } = statusIcons[kind]
        return <span className={`status-icon status-${kind}`} data-status={kind} title={label} key={kind}><Icon size={13} /></span>
      })}
      <span className="status-focus-hint">{states.map(state => state.label).join('・')}</span>
    </span>
  )
}
