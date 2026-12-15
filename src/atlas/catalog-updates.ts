// Dates refer to catalog updates, as recorded in the corresponding data quality reports.
export const catalogUpdates: Readonly<Record<number, readonly { label: string; date: string; sources: readonly { label: string; url: string }[] }[]>> = {
  2027: [
    { label: '中央競馬', date: '2026-12-14', sources: [
      import.meta.env.MODE === 'publication'
        ? { label: 'JRA', url: 'https://www.jra.go.jp/' }
        : { label: 'JRA 2027年度競馬番組', url: 'https://www.jra.go.jp/keiba/program/2027/index.html' },
    ] },
    { label: '地方ダートグレード競走', date: '2026-12-14', sources: [
      import.meta.env.MODE === 'publication'
        ? { label: 'NAR', url: 'https://www.keiba.go.jp/' }
        : { label: 'NAR ダートグレード競走', url: 'https://www.keiba.go.jp/dirtgraderace/' },
    ] },
    { label: '地方独自重賞', date: '2026-12-15', sources: [
      { label: 'NAR 地方競馬情報サイト', url: 'https://www.keiba.go.jp/' },
      import.meta.env.MODE === 'publication'
        ? { label: '南関東4競馬場', url: 'https://www.nankankeiba.com/' }
        : { label: '南関東4競馬場の重賞日程', url: 'https://www.nankankeiba.com/grace_list/2027.do' },
    ] },
    { label: '海外競走', date: '2026-12-15', sources: [
      ...(import.meta.env.MODE === 'publication' ? [
        { label: 'JRA', url: 'https://www.jra.go.jp/' },
        { label: 'HKJC', url: 'https://www.hkjc.com/' },
      ] : [
        { label: 'JRA 海外遠征記録', url: 'https://www.jra.go.jp/keiba/overseas/historia/2026.html' },
        { label: 'HKJC 国際競走', url: 'https://racing.hkjc.com/en-us/international-racing/index' },
      ]),
    ] },
  ],
}

export function latestCatalogUpdate(year: number) {
  return catalogUpdates[year]?.map(entry => entry.date).sort().at(-1)
}
