import { useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { cardGradeLabel, countryLabel, displayTiming, editionGradeTone, venueLabel } from './graph-data.ts'
import type { Atlas } from './graph-data.ts'
import { raceSearchIndex, searchRaces } from './race-search.ts'
import type { SearchRace } from './race-search.ts'

export function RaceSearch({ atlas, year, onOpen }: { atlas: Atlas; year: number; onOpen: (item: SearchRace) => void }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const index = useMemo(() => raceSearchIndex(atlas, year), [atlas, year])
  const matches = useMemo(() => searchRaces(index, query), [index, query])
  const showResults = open && query.trim() !== ''
  return (
    <section className="race-search" aria-label="競走検索"
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
      onKeyDown={event => {
        if (event.key === 'Escape' && showResults && !event.nativeEvent.isComposing) {
          event.preventDefault()
          field.current?.focus({ preventScroll: true })
          setOpen(false)
        }
      }}>
      <div className="race-search-field">
        <Search size={17} aria-hidden />
        <input ref={field} type="text" inputMode="search" autoComplete="off" aria-label="競走名を検索"
          placeholder="競走名・略称で検索" value={query}
          onFocus={() => setOpen(true)} onChange={event => { setQuery(event.target.value); setOpen(true) }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'ArrowDown' && matches.length > 0 && showResults) {
              event.preventDefault()
              list.current?.querySelector('button')?.focus()
            }
            if (event.key === 'Enter' && matches.length > 0 && showResults) {
              setOpen(false)
              onOpen(matches[0])
            }
          }} />
        {query && <button type="button" className="search-clear" aria-label="検索をクリア" onClick={() => {
          setQuery('')
          field.current?.focus()
        }}><X size={15} aria-hidden /></button>}
      </div>
      {showResults && <div className="search-results">
        <p role="status">{matches.length ? `${matches.length}件の競走` : '一致する競走がありません'}</p>
        {matches.length > 0 && <ul ref={list} aria-label="検索結果"
          onKeyDown={event => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            const buttons = [...event.currentTarget.querySelectorAll('button')]
            const next = buttons.indexOf(event.target as HTMLButtonElement) + (event.key === 'ArrowDown' ? 1 : -1)
            event.preventDefault()
            if (next < 0) field.current?.focus()
            else buttons[next]?.focus()
          }}>
          {matches.map(({ race, edition, names }) => {
            return <li key={race.id}><button type="button" className="search-result" onClick={() => {
              setOpen(false)
              onOpen({ race, edition, names })
            }}>
              <span className={`grade-tag grade-${editionGradeTone(edition)}`}>{cardGradeLabel(edition)}</span>
              <span><strong>{edition.officialName ?? race.name}</strong>
                <small>{edition.year !== year && `${edition.year}年 · `}{displayTiming(edition)} · {venueLabel(edition)} · {countryLabel(race.country)}</small></span>
            </button></li>
          })}
        </ul>}
      </div>}
    </section>
  )
}
