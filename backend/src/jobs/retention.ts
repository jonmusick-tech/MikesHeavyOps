import type { Db } from '../db/types'
import { forgetOldLocations } from '../location/shifts'

/** Erases old positions for every tenant, each under its own retention setting. */
export async function runRetention(db: Db, onError?: (tenantId: string, error: unknown) => void): Promise<{ erased: number; failed: number }> {
  const tenants = (await db.anonymous((sql) => sql.query<{ id: string }>('SELECT id FROM list_active_tenants()'))).rows
  let erased = 0
  let failed = 0
  for (const { id } of tenants) {
    try {
      erased += await db.tenant(id, (sql) => forgetOldLocations(sql, id))
    } catch (error) {
      failed += 1
      onError?.(id, error)
    }
  }
  return { erased, failed }
}
