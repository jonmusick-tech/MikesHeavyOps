import type { Sql } from '../db/types'
import { ApiError } from '../http/errors'
import { defaultLocationPolicy } from '../shared/lib/location'
import type { GeoStamp, LocationPolicy } from '../shared/typesOps'
import type { Scope } from '../workspace/scope'

export const locationRefused = (message: string) => new ApiError(403, 'location_policy', message)
export const notClockedIn = () => new ApiError(422, 'not_clocked_in', 'Location is only accepted while you are clocked in. Send it again without a location.')

export async function loadPolicy(sql: Sql): Promise<LocationPolicy> {
  const { rows } = await sql.query<{ value: LocationPolicy }>(`SELECT value FROM workspace_records WHERE collection = 'settings' AND id = 'locationPolicy' AND NOT deleted`)
  return { ...defaultLocationPolicy(), ...rows[0]?.value }
}

/**
 * The one gate for a person's position on evidence, flags, voice notes, and attachments. Returns the shift it belongs to.
 * The shift row stays share-locked until commit, so a clock-out cannot slip in between this check and the insert.
 * location_needs_open_shift() repeats the check in the database.
 */
export async function requireOpenShift(sql: Sql, scope: Scope, geo: Pick<GeoStamp, 'capturedAt'>): Promise<string> {
  const policy = await loadPolicy(sql)
  if (policy.mode === 'fleet-only') throw locationRefused('This company does not record where people are.')
  const { rows } = await sql.query<{ id: string; consented: boolean; mode: string; inside: boolean }>(
    `SELECT id, consent_at IS NOT NULL AS consented, mode,
       $2::timestamptz BETWEEN clock_in - interval '2 minutes' AND clock_timestamp() + interval '2 minutes' AS inside
     FROM shifts WHERE employee_id = $1 AND clock_out IS NULL FOR SHARE`,
    [scope.employeeId, geo.capturedAt],
  )
  const shift = rows[0]
  if (!shift || !shift.inside) throw notClockedIn()
  if (!shift.consented || shift.mode === 'fleet-only') throw locationRefused('You did not agree to share location for this shift.')
  return shift.id
}
