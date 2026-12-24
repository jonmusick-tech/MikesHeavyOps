import { hashPassword } from '../auth/passwords'
import type { Migrator } from '../db/migrate'
import { schemaFor } from '../workspace/schemas'
import { seedTenants, type SeedTenant } from './tenants'

/** Runs on the owner connection, because the API's role cannot create a tenant or set a password. Existing tenants are left alone. */
export async function loadSeed(owner: Migrator, password: string, tenants: SeedTenant[] = seedTenants()): Promise<string[]> {
  const hash = await hashPassword(password)
  const added: string[] = []
  for (const tenant of tenants) {
    await owner.exec('BEGIN')
    try {
      // The owner is under FORCE RLS as well.
      await owner.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant.id])
      const made = await owner.query('INSERT INTO tenants (id, name, timezone) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [tenant.id, tenant.name, tenant.timezone])
      if (made.rows.length) {
        for (const row of tenant.users) {
          await owner.query('INSERT INTO users (tenant_id, id, email, name, title, employee_id, password_hash) VALUES ($1, $2, $3, $4, $5, $6, $7)', [tenant.id, row.id, row.email, row.name, row.title, row.employeeId, hash])
          await owner.query('INSERT INTO memberships (tenant_id, user_id, role) VALUES ($1, $2, $3)', [tenant.id, row.id, row.role])
        }
        await owner.query('INSERT INTO workspace_heads (tenant_id, version) VALUES ($1, 1)', [tenant.id])
        for (const { collection, id, value } of tenant.records) {
          const checked = schemaFor(collection, id)?.safeParse(value)
          if (!checked?.success) throw new Error(`Seed ${tenant.id}/${collection}/${id}: ${checked?.error.issues[0]?.path.join('.')} ${checked?.error.issues[0]?.message}`)
          await owner.query(`INSERT INTO workspace_records (tenant_id, collection, id, value, version, created_by, updated_by) VALUES ($1, $2, $3, $4::jsonb, 1, 'seed', 'seed')`, [tenant.id, collection, id, JSON.stringify(checked.data)])
        }
        added.push(tenant.id)
      }
      await owner.exec('COMMIT')
    } catch (error) {
      await owner.exec('ROLLBACK')
      throw error
    }
  }
  return added
}
