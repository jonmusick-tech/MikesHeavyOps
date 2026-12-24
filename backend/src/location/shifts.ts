import type { Sql } from '../db/types'
import { ApiError, invalid } from '../http/errors'
import { insideSite } from '../shared/lib/location'
import type { Job } from '../shared/types'
import type { GeoStamp, LocationMode, Shift } from '../shared/typesOps'
import { audit } from '../workspace/audit'
import type { Scope } from '../workspace/scope'
import { loadPolicy, locationRefused } from './guard'

interface Row {
  id: string
  employee_id: string
  job_id: string
  clock_in: Date
  clock_out: Date | null
  consent_at: Date | null
  mode: LocationMode
  inside_site: boolean | null
  in_latitude: number | null; in_longitude: number | null; in_accuracy_m: number | null; in_captured_at: Date | null; in_source: GeoStamp['source'] | null
  out_latitude: number | null; out_longitude: number | null; out_accuracy_m: number | null; out_captured_at: Date | null; out_source: GeoStamp['source'] | null
}

const iso = (value: Date | null) => (value ? new Date(value).toISOString() : '')

function geoOf(row: Row, side: 'in' | 'out'): GeoStamp | null {
  const latitude = row[`${side}_latitude`]
  const longitude = row[`${side}_longitude`]
  if (latitude === null || longitude === null) return null
  return { latitude, longitude, accuracyM: row[`${side}_accuracy_m`] ?? 0, capturedAt: iso(row[`${side}_captured_at`]), source: row[`${side}_source`] ?? 'device' }
}

const toShift = (row: Row, breadcrumbs: GeoStamp[] = []): Shift => ({
  id: row.id, employeeId: row.employee_id, jobId: row.job_id, clockIn: iso(row.clock_in), clockOut: iso(row.clock_out), consentAt: iso(row.consent_at), mode: row.mode,
  inGeo: geoOf(row, 'in'), outGeo: geoOf(row, 'out'), insideSite: row.inside_site, breadcrumbs,
})

const employeeOf = (scope: Scope): string => {
  if (!scope.employeeId) throw new ApiError(422, 'no_employee', 'Your login is not linked to a person on the crew list. An administrator can link it.')
  return scope.employeeId
}

async function breadcrumbsFor(sql: Sql, shiftIds: string[]): Promise<Map<string, GeoStamp[]>> {
  const map = new Map<string, GeoStamp[]>()
  if (!shiftIds.length) return map
  const { rows } = await sql.query<{ shift_id: string; latitude: number; longitude: number; accuracy_m: number; captured_at: Date; source: GeoStamp['source'] }>(
    'SELECT shift_id, latitude, longitude, accuracy_m, captured_at, source FROM shift_breadcrumbs WHERE shift_id = ANY($1::uuid[]) ORDER BY captured_at',
    [shiftIds],
  )
  for (const row of rows) map.set(row.shift_id, [...(map.get(row.shift_id) ?? []), { latitude: row.latitude, longitude: row.longitude, accuracyM: row.accuracy_m, capturedAt: iso(row.captured_at), source: row.source }])
  return map
}

export async function clockIn(sql: Sql, scope: Scope, input: { jobId: string; consent: boolean; geo?: GeoStamp | null }): Promise<Shift> {
  const employeeId = employeeOf(scope)
  const policy = await loadPolicy(sql)
  const geo = input.geo ?? null
  if (geo && !input.consent) throw invalid('consent: must be true to send a location.')
  if (geo && policy.mode === 'fleet-only') throw locationRefused('This company does not record where people are.')
  const age = geo ? Date.now() - Date.parse(geo.capturedAt) : 0
  if (geo && (age > 5 * 60_000 || age < -2 * 60_000)) throw new ApiError(422, 'stale_location', 'That location reading is too old. Take a new one or clock in without it.')

  const job = (await sql.query<{ value: Job }>(`SELECT value FROM workspace_records WHERE collection = 'jobs' AND id = $1 AND NOT deleted`, [input.jobId])).rows[0]?.value
  if (!job) throw invalid('jobId: that job does not exist.')
  const { rows } = await sql.query<Row>(
    `INSERT INTO shifts (tenant_id, user_id, employee_id, job_id, consent_at, mode, inside_site, in_latitude, in_longitude, in_accuracy_m, in_captured_at, in_source)
     VALUES ($1, $2, $3, $4, CASE WHEN $5 THEN now() END, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (tenant_id, employee_id) WHERE clock_out IS NULL DO NOTHING RETURNING *`,
    [scope.tenantId, scope.id, employeeId, input.jobId, input.consent, policy.mode, insideSite(geo, job.site, policy.geofenceRadiusM), geo?.latitude ?? null, geo?.longitude ?? null, geo?.accuracyM ?? null, geo?.capturedAt ?? null, geo?.source ?? null],
  )
  if (!rows[0]) throw new ApiError(409, 'already_clocked_in', 'You are already clocked in. Clock out first.')
  await audit(sql, scope, 'shift.clock_in', 'Clocked in', { shiftId: rows[0].id, jobId: input.jobId, consent: input.consent, located: geo !== null, mode: policy.mode })
  return toShift(rows[0])
}

export async function clockOut(sql: Sql, scope: Scope, geo: GeoStamp | null): Promise<Shift> {
  const { rows } = await sql.query<Row>('SELECT * FROM shifts WHERE employee_id = $1 AND clock_out IS NULL FOR UPDATE', [employeeOf(scope)])
  const open = rows[0]
  if (!open) throw new ApiError(409, 'not_clocked_in', 'You are not clocked in.')
  if (geo) {
    const policy = await loadPolicy(sql)
    if (policy.mode === 'fleet-only' || open.mode === 'fleet-only' || !open.consent_at) throw locationRefused('Location is not recorded for this shift. Clock out without it.')
    const at = Date.parse(geo.capturedAt)
    if (at < new Date(open.clock_in).getTime() - 120_000 || at > Date.now() + 120_000) throw new ApiError(422, 'stale_location', 'That location reading is not from this shift. Clock out without it.')
  }
  const closed = await sql.query<Row>(
    `UPDATE shifts SET clock_out = greatest(clock_in, clock_timestamp()), out_latitude = $2, out_longitude = $3, out_accuracy_m = $4, out_captured_at = $5, out_source = $6 WHERE id = $1 RETURNING *`,
    [open.id, geo?.latitude ?? null, geo?.longitude ?? null, geo?.accuracyM ?? null, geo?.capturedAt ?? null, geo?.source ?? null],
  )
  await audit(sql, scope, 'shift.clock_out', 'Clocked out', { shiftId: open.id, located: geo !== null })
  return toShift(closed.rows[0], (await breadcrumbsFor(sql, [open.id])).get(open.id))
}

export async function addBreadcrumbs(sql: Sql, scope: Scope, points: GeoStamp[]): Promise<{ accepted: number }> {
  const employeeId = employeeOf(scope)
  const policy = await loadPolicy(sql)
  if (policy.mode !== 'active-breadcrumbs') throw locationRefused('This company does not collect location during a shift.')
  const { rows } = await sql.query<{ id: string; mode: LocationMode; consented: boolean }>(
    'SELECT id, mode, consent_at IS NOT NULL AS consented FROM shifts WHERE employee_id = $1 AND clock_out IS NULL FOR SHARE', [employeeId])
  const shift = rows[0]
  if (!shift) throw new ApiError(409, 'not_clocked_in', 'You are not clocked in.')
  // Consent covers the policy that was in force at clock-in. A switch to breadcrumbs takes effect at the next one.
  if (shift.mode !== 'active-breadcrumbs' || !shift.consented) throw locationRefused('You did not agree to location during this shift.')
  const saved = await sql.query(
    `INSERT INTO shift_breadcrumbs (tenant_id, shift_id, captured_at, latitude, longitude, accuracy_m, source)
     SELECT $1, s.id, p.at, p.latitude, p.longitude, p.accuracy, p.source
     FROM unnest($3::timestamptz[], $4::float8[], $5::float8[], $6::float8[], $7::text[]) AS p(at, latitude, longitude, accuracy, source)
     JOIN shifts s ON s.id = $2 AND s.clock_out IS NULL AND p.at >= s.clock_in - interval '2 minutes' AND p.at <= clock_timestamp() + interval '2 minutes'
     ON CONFLICT DO NOTHING RETURNING shift_id`,
    [scope.tenantId, shift.id, points.map((row) => row.capturedAt), points.map((row) => row.latitude), points.map((row) => row.longitude), points.map((row) => row.accuracyM), points.map((row) => row.source)],
  )
  return { accepted: saved.rows.length }
}

export async function myShifts(sql: Sql, scope: Scope): Promise<{ current: Shift | null; recent: Shift[] }> {
  if (!scope.employeeId) return { current: null, recent: [] }
  const { rows } = await sql.query<Row>('SELECT * FROM shifts WHERE employee_id = $1 ORDER BY clock_out IS NULL DESC, clock_in DESC LIMIT 21', [scope.employeeId])
  const crumbs = await breadcrumbsFor(sql, rows.map((row) => row.id))
  const shifts = rows.map((row) => toShift(row, crumbs.get(row.id)))
  return { current: shifts.find((row) => !row.clockOut) ?? null, recent: shifts.filter((row) => row.clockOut) }
}

export async function listShifts(sql: Sql, scope: Scope, date: string): Promise<Shift[]> {
  const { rows } = await sql.query<Row>('SELECT * FROM shifts WHERE (clock_in AT TIME ZONE $1)::date = $2::date ORDER BY clock_in LIMIT 2000', [scope.timezone, date])
  const visible = rows.filter((row) => {
    if (row.employee_id === scope.employeeId) return true
    if (scope.role === 'Day Worker' || !scope.can('do.schedule')) return false
    return scope.role !== 'Site Boss' || scope.crewMembers.has(row.employee_id)
  })
  const traced = visible.filter((row) => row.employee_id === scope.employeeId || scope.can('do.admin'))
  const crumbs = await breadcrumbsFor(sql, traced.map((row) => row.id))
  const others = traced.filter((row) => row.employee_id !== scope.employeeId && crumbs.has(row.id))
  if (others.length) await audit(sql, scope, 'location.breadcrumbs_read', `Read location trails of ${others.length} shift${others.length === 1 ? '' : 's'}`, { date, shifts: others.map((row) => ({ shiftId: row.id, employeeId: row.employee_id })) })
  return visible.map((row) => toShift(row, crumbs.get(row.id)))
}

/** Erases positions past the tenant's retention period, and bumps the affected records so phones drop their copies too. */
export async function forgetOldLocations(sql: Sql, tenantId: string): Promise<number> {
  const { retentionDays } = await loadPolicy(sql)
  const stale = await sql.query<{ collection: string; record_id: string }>(
    `SELECT collection, record_id FROM capture_locations WHERE latitude IS NOT NULL AND captured_at < now() - make_interval(days => $1)`, [retentionDays])
  if (stale.rows.length) {
    const head = await sql.query<{ version: string }>('UPDATE workspace_heads SET version = version + 1 WHERE tenant_id = $1 RETURNING version', [tenantId])
    await sql.query(
      `UPDATE workspace_records SET version = $3 WHERE (collection, id) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
      [stale.rows.map((row) => row.collection), stale.rows.map((row) => row.record_id), head.rows[0].version],
    )
  }
  const { rows } = await sql.query<{ erased: number }>('SELECT forget_old_locations($1) AS erased', [retentionDays])
  if (rows[0].erased) await audit(sql, { id: 'system', name: 'Retention job', role: 'system', tenantId }, 'location.retention', `Erased ${rows[0].erased} positions older than ${retentionDays} days`, { retentionDays })
  return rows[0].erased
}
