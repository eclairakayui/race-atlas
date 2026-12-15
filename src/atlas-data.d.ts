declare module '@atlas/overseas.json' {
  const history: {
    years: number[]
    groups: {
      raceId: string | null
      years?: number[]
      lastYear?: number
      startCount?: number
      starts: { year: number; affiliation: string; horse?: string; sourceUrl?: string }[]
    }[]
  }
  export default history
}
