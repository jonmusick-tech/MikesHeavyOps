import { z } from 'zod'
import type { Db } from '../db/types'
import type { Router } from '../http/route'
import { addBreadcrumbs, clockIn, clockOut, listShifts, myShifts } from '../location/shifts'
import { localDate } from '../time'
import { geoSchema, ID } from '../workspace/schemas'

const stamp = z.union([z.literal(''), z.iso.datetime()])
const shift = z.strictObject({
  id: z.string(), employeeId: z.string(), jobId: z.string(), clockIn: stamp, clockOut: stamp, consentAt: stamp, mode: z.enum(['geofence-ping', 'active-breadcrumbs', 'fleet-only']),
  inGeo: geoSchema.nullable(), outGeo: geoSchema.nullable(), insideSite: z.boolean().nullable(), breadcrumbs: z.array(geoSchema),
})
const geo = geoSchema.nullable().optional()

export function shiftRoutes(router: Router, deps: { db: Db }): void {
  const { db } = deps

  router.secure({
    method: 'POST', url: '/v1/shifts/clock-in', tag: 'Location', summary: 'Start a shift. Location is optional and needs consent.', caps: ['do.ownWork'],
    body: z.strictObject({ jobId: ID, consent: z.boolean(), geo }), reply: shift,
    handler: ({ scope, body }) => db.tenant(scope.tenantId, (sql) => clockIn(sql, scope, body)),
  })
  router.secure({
    // No capability here: a permission change must never trap somebody in an open, trackable shift.
    method: 'POST', url: '/v1/shifts/clock-out', tag: 'Location', summary: 'End the shift. No location is accepted after this.',
    body: z.strictObject({ geo }), reply: shift,
    handler: ({ scope, body }) => db.tenant(scope.tenantId, (sql) => clockOut(sql, scope, body.geo ?? null)),
  })
  router.secure({
    method: 'POST', url: '/v1/shifts/breadcrumbs', tag: 'Location', summary: 'Add readings to the open shift, when the policy and the worker allow it.', caps: ['do.ownWork'],
    body: z.strictObject({ points: z.array(geoSchema).min(1).max(50) }), reply: z.strictObject({ accepted: z.number() }),
    handler: ({ scope, body }) => db.tenant(scope.tenantId, (sql) => addBreadcrumbs(sql, scope, body.points)),
  })
  router.secure({
    method: 'GET', url: '/v1/shifts/me', tag: 'Location', summary: 'The caller’s own shifts and everything recorded in them.',
    reply: z.strictObject({ current: shift.nullable(), recent: z.array(shift) }),
    handler: ({ scope }) => db.tenant(scope.tenantId, (sql) => myShifts(sql, scope)),
  })
  router.secure({
    method: 'GET', url: '/v1/shifts', tag: 'Location', summary: 'Shifts for one day. Breadcrumbs only for the person and for administrators, and each administrator read is logged.',
    query: z.object({ date: z.iso.date().optional() }), reply: z.strictObject({ shifts: z.array(shift) }),
    handler: ({ scope, query }) => db.tenant(scope.tenantId, async (sql) => ({ shifts: await listShifts(sql, scope, query.date ?? localDate(scope.timezone)) })),
  })
}
