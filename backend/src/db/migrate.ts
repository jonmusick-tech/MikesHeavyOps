import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The owner connection. `exec` runs a whole file, `query` runs one statement with parameters. */
export interface Migrator {
  exec(text: string): Promise<unknown>
  query<T>(text: string, params?: unknown[]): Promise<{ rows: T[] }>
}

const here = dirname(fileURLToPath(import.meta.url))

/** Next to the bundle in dist/, or at the package root when run from source. */
export function migrationsDir(): string {
  const bundled = join(here, 'migrations')
  return existsSync(bundled) ? bundled : resolve(here, '../../migrations')
}

export async function migrate(db: Migrator, dir = migrationsDir()): Promise<string[]> {
  const files = (await readdir(dir)).filter((name) => /^\d{4}_[\w-]+\.sql$/.test(name)).sort()
  if (!files.length) throw new Error(`No migrations found in ${dir}`)
  await db.query(`SELECT pg_advisory_lock(hashtextextended('heavyops:migrate', 0))`)
  try {
    await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())')
    const { rows } = await db.query<{ name: string; sha256: string }>('SELECT name, sha256 FROM schema_migrations')
    const done = new Map(rows.map((row) => [row.name, row.sha256]))
    for (const name of done.keys()) if (!files.includes(name)) throw new Error(`${name} was applied to this database but its file is missing`)

    const applied: string[] = []
    for (const name of files) {
      const text = await readFile(join(dir, name), 'utf8')
      const sha256 = createHash('sha256').update(text).digest('hex')
      const before = done.get(name)
      if (before === sha256) continue
      if (before) throw new Error(`${name} changed after it was applied. Add a new migration instead.`)
      await db.exec('BEGIN')
      try {
        await db.exec(text)
        await db.query('INSERT INTO schema_migrations (name, sha256) VALUES ($1, $2)', [name, sha256])
        await db.exec('COMMIT')
      } catch (error) {
        await db.exec('ROLLBACK')
        throw error
      }
      applied.push(name)
    }
    return applied
  } finally {
    await db.query(`SELECT pg_advisory_unlock(hashtextextended('heavyops:migrate', 0))`)
  }
}
