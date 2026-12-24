import pg from 'pg'
import type { Migrator } from '../db/migrate'

/** The owner login. Used by migrate, seed, tenant:create, and user:password, and never by the running API. */
export async function withOwner<T>(fn: (owner: Migrator) => Promise<T>): Promise<T> {
  const url = process.env.MIGRATE_DATABASE_URL
  if (!url) throw new Error('Set MIGRATE_DATABASE_URL to the schema owner. This is not the API login.')
  const client = new pg.Client({ connectionString: url, application_name: 'heavyops-admin' })
  await client.connect()
  try {
    return await fn({ exec: (text) => client.query(text), query: (text, params) => client.query(text, params) as never })
  } finally {
    await client.end()
  }
}

/** Read from stdin, so it stays out of shell history and the process list. */
export async function readPassword(min: number): Promise<string> {
  if (process.stdin.isTTY) console.error('Password, then Enter and Ctrl-D:')
  let password = ''
  for await (const chunk of process.stdin) password += chunk
  password = password.replace(/\r?\n$/, '')
  if (password.length < min || password.length > 200) throw new Error(`Use ${min} to 200 characters.`)
  return password
}

/** Prints one line and exits nonzero. Stack traces from a CLI are rarely what an operator needs. */
export function run(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  })
}
