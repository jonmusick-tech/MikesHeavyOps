import { createHash, randomUUID } from 'node:crypto'
import type { Db, Sql } from '../db/types'
import { ApiError, forbidden, invalid, notFound } from '../http/errors'
import { requireOpenShift } from '../location/guard'
import type { EvidenceLinks, GeoStamp } from '../shared/typesOps'
import type { UsageMeter } from '../usage/meter'
import { storageMonthCost } from '../usage/pricing'
import { canRead } from '../workspace/access'
import { audit } from '../workspace/audit'
import type { Scope } from '../workspace/scope'
import { checkUpload, contentDisposition, FILE_TYPES, HEAD_BYTES, magicMatches } from './policy'
import type { AntivirusScanner } from './scanner'
import type { Storage } from './storage'
import type { MetadataStripper } from './strip'

export interface EvidenceDeps {
  db: Db
  storage: Storage
  scanner: AntivirusScanner
  stripper: MetadataStripper
  meter: UsageMeter
  uploadTtlSeconds: number
  downloadTtlSeconds: number
  allowCad: boolean
  onScanError: (evidenceId: string) => void
}

export interface PresignInput {
  name: string
  mime: string
  bytes: number
  sha256: string
  links: EvidenceLinks
  capturedAt: string
  geo?: GeoStamp | null
}

export interface EvidenceStatus {
  evidenceId: string
  status: 'ready' | 'rejected' | 'scanning'
  sha256: string
  bytes: number
  reason?: string
}

interface Row {
  id: string
  object_key: string
  name: string
  mime: string
  bytes: number
  sha256: string
  links: EvidenceLinks
  created_by: string
  status: EvidenceStatus['status'] | null
  reason: string | null
  client_copy: boolean | null
}

const clientKey = (key: string) => key.replace(/\/evidence\//, '/client/')

async function load(sql: Sql, id: string): Promise<Row | null> {
  const { rows } = await sql.query<Row>(
    `SELECT e.id, e.object_key, e.name, e.mime, e.bytes::float8 AS bytes, e.sha256, e.links, e.created_by, v.status, v.reason, v.client_copy
     FROM evidence e LEFT JOIN LATERAL (
       SELECT status, reason, client_copy FROM evidence_events x WHERE x.tenant_id = e.tenant_id AND x.evidence_id = e.id ORDER BY (status <> 'scanning') DESC, x.id DESC LIMIT 1
     ) v ON true WHERE e.id = $1`,
    [id],
  )
  return rows[0] ?? null
}

const report = (row: Row, status: EvidenceStatus['status'], reason = ''): EvidenceStatus => ({ evidenceId: row.id, status, sha256: row.sha256, bytes: row.bytes, ...(reason ? { reason } : {}) })

export function createEvidence(deps: EvidenceDeps) {
  const { db, storage, scanner, stripper, meter } = deps

  async function linkable(sql: Sql, scope: Scope, links: EvidenceLinks): Promise<void> {
    // Voice and flag records are often still queued on the phone when the file goes up, so only jobs and tasks must exist.
    for (const [collection, id] of [['jobs', links.jobId], ['tasks', links.taskId]] as const) {
      if (!id) continue
      const { rows } = await sql.query<{ value: Record<string, unknown>; createdBy: string }>('SELECT value, created_by AS "createdBy" FROM workspace_records WHERE collection = $1 AND id = $2 AND NOT deleted', [collection, id])
      if (!rows[0] || !canRead(collection, id, rows[0].value, rows[0], scope)) throw invalid(`links: that ${collection === 'jobs' ? 'job' : 'task'} does not exist.`)
    }
  }

  return {
    async presign(scope: Scope, sql: Sql, input: PresignInput) {
      const file = checkUpload(input, { cad: deps.allowCad })
      if ('error' in file) throw new ApiError(422, 'file_rejected', file.error)
      await linkable(sql, scope, input.links)
      if (Date.parse(input.capturedAt) > Date.now() + 5 * 60_000) throw invalid('capturedAt: is in the future.')

      const geo = input.geo ?? null
      const shiftId = geo ? await requireOpenShift(sql, scope, geo) : null
      // The file's own time has to be inside the shift too, or an old photo could be given today's position.
      if (geo) await requireOpenShift(sql, scope, input)
      const id = randomUUID()
      const key = `t/${scope.tenantId}/evidence/${id}.${file.ext}`
      await sql.query(
        `INSERT INTO evidence (tenant_id, id, object_key, name, mime, kind, bytes, sha256, links, captured_at, latitude, longitude, accuracy_m, shift_id, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, $13, $14, $15)`,
        [scope.tenantId, id, key, file.name, file.mime, file.kind, input.bytes, input.sha256, JSON.stringify(input.links), input.capturedAt, geo?.latitude ?? null, geo?.longitude ?? null, geo?.accuracyM ?? null, shiftId, scope.id],
      )
      await audit(sql, scope, 'evidence.presign', 'Evidence upload started', { evidenceId: id, kind: file.kind, bytes: input.bytes, sha256: input.sha256, located: geo !== null })
      const grant = await storage.presignPut({ key, mime: file.mime, bytes: input.bytes, sha256: input.sha256, ttlSeconds: deps.uploadTtlSeconds })
      return { evidenceId: id, upload: { url: grant.url, method: 'PUT' as const, headers: grant.headers }, expiresIn: deps.uploadTtlSeconds }
    },

    async complete(scope: Scope, id: string): Promise<EvidenceStatus> {
      const row = await db.tenant(scope.tenantId, (sql) => load(sql, id))
      if (!row || row.created_by !== scope.id) throw notFound()
      if (row.status === 'ready' || row.status === 'rejected') return report(row, row.status, row.reason ?? '')

      const size = await storage.size(row.object_key)
      if (size === null) throw new ApiError(409, 'not_uploaded', 'The file has not arrived yet.')

      const verdict = await inspect(row, size)
      if (verdict.status === 'rejected') await storage.remove(row.object_key)

      return db.tenant(scope.tenantId, async (sql) => {
        const saved = await sql.query(
          `INSERT INTO evidence_events (tenant_id, evidence_id, status, reason, sha256, bytes, scanner, client_copy, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (tenant_id, evidence_id) WHERE status IN ('ready', 'rejected') DO NOTHING RETURNING id`,
          [scope.tenantId, id, verdict.status, verdict.reason, verdict.sha256, size, scanner.name, verdict.clientCopy, scope.id],
        )
        if (!saved.rows.length) {
          const done = await load(sql, id)
          return report(row, done?.status ?? 'scanning', done?.reason ?? '')
        }
        if (verdict.status === 'ready') {
          await meter.record(sql, { tenantId: scope.tenantId, timezone: scope.timezone, role: scope.role, harnessId: 'evidence', kind: 'storage', provider: 's3', model: 'standard' }, { storageBytes: size, costUsd: storageMonthCost(size) })
        }
        await audit(sql, scope, `evidence.${verdict.status}`, `Evidence ${verdict.status}`, { evidenceId: id, sha256: verdict.sha256, reason: verdict.reason, scanner: scanner.name })
        return report(row, verdict.status, verdict.reason)
      })
    },

    async url(scope: Scope, id: string, variant: 'original' | 'client') {
      return db.tenant(scope.tenantId, async (sql) => {
        const row = await load(sql, id)
        if (!row || !canRead('attachments', id, { links: row.links }, { createdBy: row.created_by }, scope)) throw notFound()
        if (row.status !== 'ready') throw new ApiError(409, 'not_ready', 'This file has not passed its checks.')
        const type = { mime: row.mime, disposition: contentDisposition(row.mime, row.name), ttlSeconds: deps.downloadTtlSeconds }
        if (variant === 'original') return { url: await storage.presignGet(row.object_key, type), expiresIn: deps.downloadTtlSeconds }
        if (!scope.any('page.changes', 'do.approveCO', 'do.triage', 'page.jobcost') && row.created_by !== scope.id) throw forbidden()
        if (!row.client_copy) throw new ApiError(422, 'no_client_copy', 'A copy without location data can only be made from JPEG, PNG, and WebP photos. This file may still contain it, so it was not sent.')
        await audit(sql, scope, 'evidence.client_copy', 'Client copy opened', { evidenceId: id })
        return { url: await storage.presignGet(clientKey(row.object_key), type), expiresIn: deps.downloadTtlSeconds }
      })
    },
  }

  /** One pass over the stored bytes: hash, type, and virus scan. The declared values were signed, but storage is still checked. */
  async function inspect(row: Row, size: number): Promise<{ status: EvidenceStatus['status']; reason: string; sha256: string; clientCopy: boolean }> {
    const reject = (reason: string, sha256 = '') => ({ status: 'rejected' as const, reason, sha256, clientCopy: false })
    if (size !== row.bytes) return reject('The size does not match what was declared.')
    const hash = createHash('sha256')
    const strips = stripper.supports(row.mime)
    const held: Buffer[] = []
    let head = Buffer.alloc(0)
    let seen = 0
    const pump = async function* (source: AsyncIterable<Uint8Array>) {
      for await (const part of source) {
        const chunk = Buffer.from(part)
        hash.update(chunk)
        seen += chunk.length
        if (head.length < HEAD_BYTES) head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.length)])
        if (strips && seen <= FILE_TYPES[row.mime].maxBytes) held.push(chunk)
        yield chunk
      }
    }
    const stream = pump(await storage.read(row.object_key))
    let threat = ''
    let scanned = true
    try {
      const result = await scanner.scan(stream)
      threat = result.clean ? '' : result.threat || 'unknown'
    } catch {
      scanned = false
      deps.onScanError(row.id)
    }
    // A scanner may stop early or, like the no-op one, never read. Its for-await closes the generator, so read again when short.
    let sha256: string
    if (seen === size) sha256 = hash.digest('hex')
    else {
      const again = createHash('sha256')
      held.length = 0
      head = Buffer.alloc(0)
      for await (const part of await storage.read(row.object_key)) {
        const chunk = Buffer.from(part)
        again.update(chunk)
        if (head.length < HEAD_BYTES) head = Buffer.concat([head, chunk.subarray(0, HEAD_BYTES - head.length)])
        if (strips) held.push(chunk)
      }
      sha256 = again.digest('hex')
    }
    if (sha256 !== row.sha256) return reject('The file does not match its hash.', sha256)
    if (!magicMatches(row.mime, head)) return reject('The contents do not match the file type.', sha256)
    if (threat) return reject('The virus scan found a threat.', sha256)
    if (!scanned) return { status: 'scanning', reason: 'The virus scanner is not answering. Try again shortly.', sha256, clientCopy: false }

    let clientCopy = false
    if (strips) {
      try {
        await storage.put(clientKey(row.object_key), stripper.strip(Buffer.concat(held), row.mime), row.mime)
        clientCopy = true
      } catch {
        // The original is still good evidence. There is simply no client copy to hand out.
      }
    }
    return { status: 'ready', reason: '', sha256, clientCopy }
  }
}

export type EvidenceService = ReturnType<typeof createEvidence>
