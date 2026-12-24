import type { Db } from '../db/types'
import type { Scope } from '../workspace/scope'
import { sha256 } from '../auth/tokens'
import { ApiError, invalid } from './errors'

export interface Outcome {
  status: number
  body: unknown
  replayed: boolean
}

/** Same JSON in a different key order is the same request. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value !== 'object' || value === null) return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => [key, canonical(item)]))
}

export const fingerprint = (parts: unknown[]): string => sha256(JSON.stringify(canonical(parts)))

/**
 * Runs a write once per key. The claim is committed before the work starts, so two copies of a request that arrive
 * together cannot both run. A failed request releases its key, because the client has to be able to try again.
 */
export async function once(db: Db, scope: Scope, key: string | undefined, hash: string, run: () => Promise<{ status: number; body: unknown }>): Promise<Outcome> {
  if (key === undefined) return { ...(await run()), replayed: false }
  if (!/^[\x21-\x7e]{8,200}$/.test(key)) throw invalid('Idempotency-Key: use 8 to 200 printable characters.')

  const claim = await db.tenant(scope.tenantId, async (sql) => {
    // Keys last a day. A claim with no result after two minutes belonged to a process that died.
    await sql.query(`DELETE FROM idempotency_keys WHERE user_id = $1 AND (created_at < now() - interval '1 day' OR (key = $2 AND status IS NULL AND created_at < now() - interval '2 minutes'))`, [scope.id, key])
    const made = await sql.query('INSERT INTO idempotency_keys (tenant_id, user_id, key, request_hash) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING key', [scope.tenantId, scope.id, key, hash])
    if (made.rows.length) return null
    const held = await sql.query<{ request_hash: string; status: number | null; response: unknown }>('SELECT request_hash, status, response FROM idempotency_keys WHERE user_id = $1 AND key = $2', [scope.id, key])
    return held.rows[0]
  })
  if (claim) {
    if (claim.request_hash !== hash) throw new ApiError(409, 'idempotency_mismatch', 'This key was already used for a different request.')
    if (claim.status === null) throw new ApiError(409, 'in_progress', 'The first request with this key is still running.', { 'retry-after': '2' })
    return { status: claim.status, body: claim.response, replayed: true }
  }
  try {
    const result = await run()
    await db.tenant(scope.tenantId, (sql) => sql.query('UPDATE idempotency_keys SET status = $3, response = $4::jsonb WHERE user_id = $1 AND key = $2', [scope.id, key, result.status, JSON.stringify(result.body ?? null)]))
    return { ...result, replayed: false }
  } catch (error) {
    await db.tenant(scope.tenantId, (sql) => sql.query('DELETE FROM idempotency_keys WHERE user_id = $1 AND key = $2 AND status IS NULL', [scope.id, key]))
    throw error
  }
}
