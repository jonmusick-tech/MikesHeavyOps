import type { PGlite, Transaction } from '@electric-sql/pglite'
import { enterTenant, type Db, type Sql } from './types'

const wrap = (tx: Pick<Transaction, 'query'>): Sql => ({
  async query<T>(text: string, params?: unknown[]) {
    const result = await tx.query<T>(text, params)
    return { rows: result.rows, rowCount: result.affectedRows ? result.affectedRows : result.rows.length }
  },
})

/**
 * PGlite is Postgres in one process with one superuser session. Each transaction drops to heavyops_app first,
 * so RLS and grants apply here the same way they do on a server.
 */
export function createPgliteDb(lite: PGlite): Db {
  const held = new Set<string>()
  const transaction = <T>(role: 'heavyops_app' | 'heavyops_ai', tenantId: string | null, fn: (sql: Sql) => Promise<T>): Promise<T> =>
    lite.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}`)
      const sql = wrap(tx)
      if (tenantId !== null) await enterTenant(sql, tenantId)
      return fn(sql)
    }) as Promise<T>

  return {
    tenant: (tenantId, fn) => transaction('heavyops_app', tenantId, fn),
    ai: (tenantId, fn) => transaction('heavyops_ai', tenantId, fn),
    anonymous: (fn) => transaction('heavyops_app', null, fn),
    async exclusive(name, fn) {
      if (held.has(name)) return null
      held.add(name)
      try {
        return await fn()
      } finally {
        held.delete(name)
      }
    },
    async ping() {
      await lite.query('SELECT 1')
    },
    close: () => lite.close(),
  }
}
