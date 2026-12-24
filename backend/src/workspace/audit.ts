import type { Sql } from '../db/types'

export interface AuditActor {
  id: string
  name: string
  role: string
  tenantId: string
}

/** The database assigns sequence, time, and hash. See audit_chain() in the first migration. */
export async function audit(sql: Sql, actor: AuditActor, type: string, summary: string, detail: Record<string, unknown> = {}): Promise<void> {
  await sql.query(
    `INSERT INTO audit_log (tenant_id, seq, at, actor_id, actor, role, type, summary, detail, prev, hash)
     VALUES ($1, 0, now(), $2, $3, $4, $5, $6, $7::jsonb, '', '')`,
    [actor.tenantId, actor.id, actor.name, actor.role, type, summary, JSON.stringify(detail)],
  )
}
