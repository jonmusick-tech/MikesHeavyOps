import { z } from 'zod'
import type { Db } from '../db/types'
import type { EvidenceService } from '../evidence/service'
import type { Router } from '../http/route'
import { evidenceLinksSchema, geoSchema } from '../workspace/schemas'
import { iso } from './schemas'

const params = z.strictObject({ id: z.uuid() })

export function evidenceRoutes(router: Router, deps: { db: Db; evidence: EvidenceService }): void {
  const { db, evidence } = deps

  router.secure({
    method: 'POST', url: '/v1/evidence/presign', tag: 'Evidence', summary: 'Get a one-time upload link for exactly one file.', caps: ['do.ownWork', 'do.flag'],
    body: z.strictObject({
      name: z.string().min(1).max(300), mime: z.string().min(1).max(120), bytes: z.number().int().min(1).max(1_000_000_000), sha256: z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 lowercase hex characters'),
      links: evidenceLinksSchema, capturedAt: iso, geo: geoSchema.nullable().optional(),
    }),
    reply: z.strictObject({ evidenceId: z.string(), upload: z.strictObject({ url: z.string(), method: z.literal('PUT'), headers: z.record(z.string(), z.string()) }), expiresIn: z.number() }),
    handler: ({ scope, body }) => db.tenant(scope.tenantId, (sql) => evidence.presign(scope, sql, body)),
  })

  router.secure({
    method: 'POST', url: '/v1/evidence/:id/complete', tag: 'Evidence', summary: 'Check the uploaded file: size, type, hash, and virus scan.', params, costly: true,
    reply: z.strictObject({ evidenceId: z.string(), status: z.enum(['ready', 'rejected', 'scanning']), sha256: z.string(), bytes: z.number(), reason: z.string().optional() }),
    handler: ({ scope, params: { id } }) => evidence.complete(scope, id),
  })

  router.secure({
    method: 'GET', url: '/v1/evidence/:id/url', tag: 'Evidence', summary: 'Short-lived download link. variant=client is a copy with EXIF and GPS removed.', params,
    query: z.object({ variant: z.enum(['original', 'client']).default('original') }),
    reply: z.strictObject({ url: z.string(), expiresIn: z.number() }),
    handler: ({ scope, params: { id }, query }) => evidence.url(scope, id, query.variant),
  })
}
