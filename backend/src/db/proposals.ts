import type { ProposalStore } from '../harnesses/ports'
import type { Db } from './types'

/** The only write path AI output has. Every statement runs as heavyops_ai, which has no grant on workspace_records. */
export function proposalStore(db: Db, tenantId: string): ProposalStore {
  return {
    async saveProposal(row) {
      await db.ai(tenantId, (sql) =>
        sql.query(
          `INSERT INTO ai_proposals (tenant_id, kind, harness_id, harness_version, engine, degraded, input_sha256, output, requested_by)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
          [tenantId, row.kind, row.harnessId, row.harnessVersion, row.engine, row.degraded, row.inputSha256, JSON.stringify(row.output), row.requestedBy],
        ),
      )
    },
    async saveBriefing(row) {
      const { rows } = await db.ai(tenantId, (sql) =>
        sql.query<{ id: string; at: Date }>(
          `INSERT INTO briefings (tenant_id, harness_id, harness_version, cadence, audience, title, title_es, lines, engine, period_key)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10) ON CONFLICT DO NOTHING RETURNING id, created_at AS at`,
          [tenantId, row.harnessId, row.harnessVersion, row.cadence, row.audience, row.title, row.titleEs, JSON.stringify(row.lines), row.engine, row.periodKey],
        ),
      )
      if (!rows[0]) return null
      const { audience: _audience, periodKey: _periodKey, ...briefing } = row
      return { ...briefing, id: rows[0].id, at: new Date(rows[0].at).toISOString() }
    },
  }
}
