import pg from 'pg'

/**
 * With TEST_DATABASE_URL set (an administrator login on a throwaway server) every suite runs on real Postgres: migrations
 * as an ordinary owner, the API as heavyops_app. Roles belong to the whole server, so they are made once, before the
 * suites start in parallel. Without it, each suite gets its own PGlite.
 */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL
  if (!url) return
  const client = new pg.Client({ connectionString: url })
  await client.connect()
  for (const role of ['heavyops_app', 'heavyops_ai', 'heavyops_test_owner']) {
    const { rowCount } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role])
    if (!rowCount) await client.query(`CREATE ROLE ${role} NOSUPERUSER NOBYPASSRLS`)
  }
  await client.query('GRANT heavyops_ai TO heavyops_app')
  await client.query(`ALTER ROLE heavyops_app LOGIN PASSWORD 'app-login-for-tests'`)
  await client.query(`ALTER ROLE heavyops_test_owner LOGIN PASSWORD 'owner-login-for-tests'`)
  await client.end()
}
