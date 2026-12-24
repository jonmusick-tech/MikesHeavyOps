import pg from 'pg'
import { enterTenant, type Db, type Sql } from './types'

const wrap = (client: pg.ClientBase): Sql => ({
  async query(text, params) {
    const result = await client.query(text, params)
    return { rows: result.rows, rowCount: result.rowCount ?? 0 }
  },
})

export interface PgOptions {
  url: string
  poolMax: number
  onError: (error: Error) => void
}

export function createPgDb({ url, poolMax, onError }: PgOptions): Db {
  const pool = new pg.Pool({
    connectionString: url,
    max: poolMax,
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 15_000,
    idle_in_transaction_session_timeout: 15_000,
    application_name: 'heavyops-api',
  })
  pool.on('error', onError)

  async function transaction<T>(prepare: (sql: Sql) => Promise<void>, fn: (sql: Sql) => Promise<T>): Promise<T> {
    const client = await pool.connect()
    let broken: Error | undefined
    try {
      const sql = wrap(client)
      await client.query('BEGIN')
      await prepare(sql)
      const result = await fn(sql)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK').catch((failure: Error) => {
        broken = failure
      })
      throw error
    } finally {
      // A connection that could not roll back may still carry a tenant, so it is destroyed instead of reused.
      client.release(broken)
    }
  }

  return {
    tenant: (tenantId, fn) => transaction((sql) => enterTenant(sql, tenantId), fn),
    ai: (tenantId, fn) =>
      transaction(async (sql) => {
        await enterTenant(sql, tenantId)
        await sql.query('SET LOCAL ROLE heavyops_ai')
      }, fn),
    anonymous: (fn) => transaction(async () => {}, fn),
    async exclusive(name, fn) {
      const client = await pool.connect()
      try {
        const { rows } = await client.query<{ ok: boolean }>('SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS ok', [name])
        if (!rows[0].ok) return null
        try {
          return await fn()
        } finally {
          await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [name])
        }
      } finally {
        client.release()
      }
    },
    async ping() {
      await pool.query('SELECT 1')
    },
    close: () => pool.end(),
  }
}

export interface RoleReport {
  role: string
  problems: string[]
}

/** RLS means nothing if the API logs in as a superuser, a BYPASSRLS role, or the table owner. The server refuses to start then. */
export async function inspectRole(db: Db): Promise<RoleReport> {
  return db.anonymous(async (sql) => {
    const { rows } = await sql.query<{ role: string; super: boolean; bypass: boolean; owned: number; unforced: number; reachable: boolean }>(`
      SELECT current_user::text AS role, r.rolsuper AS super, r.rolbypassrls AS bypass,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND pg_has_role(current_user, c.relowner, 'MEMBER')) AS owned,
        (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace JOIN pg_attribute a ON a.attrelid = c.oid
          WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attname = 'tenant_id' AND NOT (c.relrowsecurity AND c.relforcerowsecurity)) AS unforced,
        EXISTS (SELECT 1 FROM tenants) AS reachable
      FROM pg_roles r WHERE r.rolname = current_user`)
    const row = rows[0]
    const problems = [
      row.super && 'it is a superuser',
      row.bypass && 'it has BYPASSRLS',
      row.owned > 0 && `it owns ${row.owned} tables`,
      row.unforced > 0 && `${row.unforced} tenant tables do not force RLS`,
      row.reachable && 'it can read tenants with no tenant set',
    ].filter((item): item is string => Boolean(item))
    return { role: row.role, problems }
  })
}
