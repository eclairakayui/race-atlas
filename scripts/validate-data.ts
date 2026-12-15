import { readFile } from 'node:fs/promises'
import { validateCatalog } from '../src/domain/validate-catalog.ts'

const path = process.argv[2] ?? new URL('../data/catalog.json', import.meta.url)
try {
  const json: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''))
  const result = validateCatalog(json)
  if (result.ok) {
    const { races, editions, routes, connections } = result.catalog
    console.log(
      `Valid catalog: ${races.length} races, ${editions.length} editions, ${routes.length} routes, ${connections.length} connections`,
    )
  } else {
    console.error(`Invalid catalog: ${path}`)
    for (const { path: pointer, message } of result.issues) {
      console.error(`${pointer}: ${message}`)
    }
    process.exitCode = 1
  }
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Could not read or parse ${path}: ${message}`)
  process.exitCode = 1
}
