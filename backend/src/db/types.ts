export interface Sql {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<{ rows: T[]; rowCount: number }>
}

export interface Db {
  /** One transaction with app.tenant_id set for its duration. Every request that touches tenant data goes through here. */
  tenant<T>(tenantId: string, fn: (sql: Sql) => Promise<T>): Promise<T>
  /** Same, but as heavyops_ai, which can insert proposals and briefings and cannot write a workspace record. */
  ai<T>(tenantId: string, fn: (sql: Sql) => Promise<T>): Promise<T>
  /** No tenant set, so RLS returns no tenant rows. Only for the SECURITY DEFINER login and scheduler functions. */
  anonymous<T>(fn: (sql: Sql) => Promise<T>): Promise<T>
  /** Runs fn while holding a cluster-wide lock. Returns null without running it when somebody else has the lock. */
  exclusive<T>(name: string, fn: () => Promise<T>): Promise<T | null>
  ping(): Promise<void>
  close(): Promise<void>
}

const TENANT_ID = /^[a-z0-9][a-z0-9-]{1,40}$/

export async function enterTenant(sql: Sql, tenantId: string): Promise<void> {
  if (!TENANT_ID.test(tenantId)) throw new Error('A tenant id is required')
  await sql.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenantId])
}
