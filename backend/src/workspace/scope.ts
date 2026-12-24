import type { Claims } from '../auth/tokens'
import type { Sql } from '../db/types'
import { unauthorized } from '../http/errors'
import { ALL_CAPABILITIES, normalizeRbac, roleCan } from '../shared/lib/rbac'
import type { UserRole } from '../shared/types'
import type { Capability, Crew } from '../shared/typesOps'
import { addWorkdays, localDate } from '../time'

/** Who is asking and what they may see. Built from verified claims and the tenant's stored matrix, never from the request. */
export interface Scope {
  id: string
  name: string
  role: UserRole
  tenantId: string
  tenantName: string
  timezone: string
  employeeId: string
  can(cap: Capability): boolean
  any(...caps: Capability[]): boolean
  /** Crews this person leads or works on, and the tasks and jobs those crews have. */
  crewIds: Set<string>
  crewMembers: Set<string>
  taskIds: Set<string>
  jobIds: Set<string>
  tomorrow: string
}

export const ROLE_RANK: Record<UserRole, number> = { 'Day Worker': 0, 'Site Boss': 1, Superintendent: 2, 'Project Manager': 3, Admin: 4 }

export const capabilitiesOf = (scope: Pick<Scope, 'can'>): Capability[] => ALL_CAPABILITIES.filter((cap) => scope.can(cap))

export async function loadScope(sql: Sql, claims: Claims): Promise<Scope> {
  // A deactivated account, a changed role, or a revoked session ends the token now, not when it expires.
  const { rows } = await sql.query<{ name: string; employeeId: string; tenantName: string; timezone: string; rbac: unknown }>(
    `SELECT u.name, u.employee_id AS "employeeId", t.name AS "tenantName", t.timezone,
       (SELECT value FROM workspace_records WHERE collection = 'settings' AND id = 'rbac' AND NOT deleted) AS rbac
     FROM users u JOIN memberships m ON m.tenant_id = u.tenant_id AND m.user_id = u.id JOIN tenants t ON t.id = u.tenant_id
     WHERE u.id = $1 AND m.active AND t.active AND m.role = $2
       AND EXISTS (SELECT 1 FROM refresh_sessions r WHERE r.family_id = $3 AND r.user_id = u.id AND r.revoked_at IS NULL)`,
    [claims.sub, claims.role, claims.sid],
  )
  const user = rows[0]
  if (!user) throw unauthorized()

  const crews = user.employeeId
    ? (await sql.query<{ value: Crew }>(
        `SELECT value FROM workspace_records WHERE collection = 'crews' AND NOT deleted AND (value->>'foremanId' = $1 OR value->'memberIds' ? $1)`,
        [user.employeeId],
      )).rows.map((row) => row.value)
    : []
  const crewIds = new Set(crews.map((row) => row.id))
  const tasks = crewIds.size
    ? (await sql.query<{ id: string; job: string }>(
        `SELECT id, value->>'jobId' AS job FROM workspace_records WHERE collection = 'tasks' AND NOT deleted AND value->>'crewId' = ANY($1::text[])`,
        [[...crewIds]],
      )).rows
    : []

  const state = { rbac: normalizeRbac(user.rbac) }
  const can = (cap: Capability) => roleCan(state, claims.role, cap)
  return {
    id: claims.sub,
    name: user.name,
    role: claims.role,
    tenantId: claims.tid,
    tenantName: user.tenantName,
    timezone: user.timezone,
    employeeId: user.employeeId,
    can,
    any: (...caps) => caps.some(can),
    crewIds,
    crewMembers: new Set(crews.flatMap((row) => [row.foremanId, ...row.memberIds])),
    taskIds: new Set(tasks.map((row) => row.id)),
    jobIds: new Set(tasks.map((row) => row.job)),
    tomorrow: addWorkdays(localDate(user.timezone), 1),
  }
}
