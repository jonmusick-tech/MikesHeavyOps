/**
 * Copies the pure domain modules the API shares with the browser app into src/shared, following relative imports.
 * The copies are committed, so backend/ builds on its own after it is lifted out of this repository.
 *
 *   node scripts/sync-shared.mjs           refresh the copies
 *   node scripts/sync-shared.mjs --check   fail when a copy has drifted (CI)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const from = resolve(here, '../../app-src/src')
const to = resolve(here, '../src/shared')
const harnessTo = resolve(here, '../src/harnesses')
const check = process.argv.includes('--check')

const ENTRIES = ['typesOps.ts', 'lib/opt/takt.ts', 'lib/opt/cutstock.ts', 'lib/opt/crewload.ts', 'lib/opt/weather.ts', 'lib/voice/distill.ts', 'lib/rbac.ts', 'lib/cascade.ts', 'lib/risk.ts', 'lib/flags.ts', 'lib/economics.ts', 'lib/location.ts', 'config/pricing.json']
const HARNESSES = ['worker', 'site-boss', 'super', 'pm', 'admin']
const BANNER = '// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.\n'

if (!existsSync(from)) {
  console.log('app-src is not here, so there is nothing to compare. Using the committed copies.')
  process.exit(0)
}

const queue = [...ENTRIES]
const seen = new Set()
const drift = []

function put(target, text) {
  const same = existsSync(target) && readFileSync(target, 'utf8') === text
  if (same) return
  drift.push(relative(resolve(here, '..'), target))
  if (check) return
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, text)
}

while (queue.length) {
  const file = queue.pop()
  if (seen.has(file)) continue
  seen.add(file)
  const text = readFileSync(join(from, file), 'utf8')
  put(join(to, file), file.endsWith('.ts') ? BANNER + text : text)
  for (const match of text.matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
    const base = relative(from, resolve(from, dirname(file), match[1]))
    const found = [base, `${base}.ts`, `${base}/index.ts`].find((path) => /\.(ts|json)$/.test(path) && existsSync(join(from, path)))
    if (!found) throw new Error(`${file} imports ${match[1]}, which was not found`)
    queue.push(found)
  }
}
for (const id of HARNESSES) put(join(harnessTo, `${id}.json`), readFileSync(join(from, 'config/harness', `${id}.json`), 'utf8'))

if (check && drift.length) {
  console.error(`Shared files have drifted. Run npm run sync:shared.\n${drift.join('\n')}`)
  process.exit(1)
}
console.log(check ? 'Shared files match.' : `Synced. ${drift.length} changed.`)
