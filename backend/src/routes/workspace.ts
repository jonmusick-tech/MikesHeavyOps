import { z } from 'zod'
import type { Db } from '../db/types'
import type { Router } from '../http/route'
import { applyChanges, type Change } from '../workspace/changes'
import { pullWorkspace } from '../workspace/pull'
import { COLLECTIONS, ID } from '../workspace/schemas'

const collection = z.enum(COLLECTIONS)
const value = z.record(z.string(), z.unknown())

export function workspaceRoutes(router: Router, deps: { db: Db }): void {
  const { db } = deps

  router.secure({
    method: 'GET', url: '/v1/workspace', tag: 'Workspace', summary: 'Records changed since a version, filtered and masked for the caller.',
    query: z.object({ since: z.coerce.number().int().min(0).max(Number.MAX_SAFE_INTEGER).default(0) }),
    reply: z.strictObject({
      version: z.number(), full: z.boolean(), masked: z.array(z.enum(['pay', 'margin', 'cost'])),
      records: z.array(z.strictObject({ collection, id: z.string(), value: value.nullable(), version: z.number(), deleted: z.boolean() })),
    }),
    handler: ({ scope, query }) => db.tenant(scope.tenantId, (sql) => pullWorkspace(sql, scope, query.since)),
  })

  router.secure({
    method: 'POST', url: '/v1/workspace/changes', tag: 'Workspace', summary: 'Save up to 200 records. Each one is accepted or refused on its own.', bodyLimit: 8_000_000,
    body: z.strictObject({
      changes: z.array(z.strictObject({ collection, id: ID, op: z.enum(['upsert', 'delete']), value: value.optional(), baseVersion: z.number().int().min(0).optional() })).min(1).max(200),
    }),
    reply: z.strictObject({ version: z.number(), applied: z.number(), rejected: z.array(z.strictObject({ collection, id: z.string(), code: z.string(), message: z.string() })) }),
    handler: ({ scope, body }) => db.tenant(scope.tenantId, (sql) => applyChanges(sql, scope, body.changes as Change[])),
  })
}
