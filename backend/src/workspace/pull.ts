import type { Sql } from '../db/types'
import type { GeoStamp } from '../shared/typesOps'
import { canRead, canReadAny, isOwn, redactPersonal } from './access'
import { GEO_COLLECTIONS } from './changes'
import { hiddenPaths, maskedCategories, maskValue } from './masking'
import { COLLECTIONS, type Collection, type RecordValue } from './schemas'
import type { Scope } from './scope'

export interface PulledRecord {
  collection: Collection
  id: string
  value: RecordValue | null
  version: number
  deleted: boolean
}

export interface Pull {
  version: number
  /** True when records is everything the caller may see, so the client replaces its copy instead of merging. */
  full: boolean
  records: PulledRecord[]
  masked: ('pay' | 'margin' | 'cost')[]
}

export async function pullWorkspace(sql: Sql, scope: Scope, since: number): Promise<Pull> {
  const head = await sql.query<{ version: string; reshaped: boolean }>(
    // A new permission matrix or crew list changes what is visible without touching the records themselves.
    `SELECT coalesce((SELECT version FROM workspace_heads), 0) AS version,
       EXISTS (SELECT 1 FROM workspace_records WHERE version > $1 AND (collection = 'crews' OR (collection = 'settings' AND id = 'rbac'))) AS reshaped`,
    [since],
  )
  const version = Number(head.rows[0].version)
  const full = since <= 0 || since > version || head.rows[0].reshaped
  const open = COLLECTIONS.filter((name) => canReadAny(name, scope))
  const { rows } = await sql.query<{
    collection: Collection; id: string; value: RecordValue; version: string; deleted: boolean; createdBy: string
    latitude: number | null; longitude: number | null; accuracy: number | null; geoAt: Date | null; source: GeoStamp['source'] | null
  }>(
    `SELECT r.collection, r.id, r.value, r.version, r.deleted, r.created_by AS "createdBy",
       l.latitude, l.longitude, l.accuracy_m AS accuracy, l.captured_at AS "geoAt", l.source
     FROM workspace_records r
     LEFT JOIN capture_locations l ON l.tenant_id = r.tenant_id AND l.collection = r.collection AND l.record_id = r.id
     WHERE r.version > $1 AND r.version <= $2 AND r.collection = ANY($3::text[]) AND ($4 = false OR NOT r.deleted)
     ORDER BY r.version, r.collection, r.id`,
    [full ? 0 : since, version, open, full],
  )

  const records: PulledRecord[] = []
  for (const row of rows) {
    const { collection, id } = row
    const base = { collection, id, version: Number(row.version) }
    const meta = { createdBy: row.createdBy }
    if (row.deleted || !canRead(collection, id, row.value, meta, scope)) {
      // On an incremental pull, a record that moved out of view is dropped from the client the same way a deleted one is.
      if (!full) records.push({ ...base, value: null, deleted: true })
      continue
    }
    const own = isOwn(collection, row.value, meta, scope)
    const value = redactPersonal(collection, maskValue(row.value, hiddenPaths(collection, id, scope, own)), scope)
    if (GEO_COLLECTIONS.has(collection)) {
      const show = row.latitude !== null && row.longitude !== null && (own || scope.can('do.triage'))
      value.geo = show ? { latitude: row.latitude, longitude: row.longitude, accuracyM: row.accuracy ?? 0, capturedAt: new Date(row.geoAt!).toISOString(), source: row.source } : null
    }
    records.push({ ...base, value, deleted: false })
  }
  return { version, full, records, masked: maskedCategories(scope) }
}
