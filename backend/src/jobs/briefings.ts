import { currentHarness, generateBriefing, type BriefingDeps } from '../briefings'
import { HARNESS_IDS } from '../harnesses/ports'
import { lastSlot } from './cron'

export interface BriefingRun {
  /** True when another copy of the job held the lock, so this one did nothing. */
  skipped: boolean
  written: number
  failed: number
}

/**
 * Safe to run every few minutes from any number of machines. One lock per run, and a unique key per scheduled slot, so a
 * briefing is written once even if the lock is lost. A tenant that fails does not stop the ones after it.
 */
export async function runDueBriefings(deps: BriefingDeps, options: { now?: Date; lookbackMinutes?: number; onError?: (tenantId: string, error: unknown) => void } = {}): Promise<BriefingRun> {
  const now = options.now ?? new Date()
  const done = await deps.db.exclusive('heavyops:briefings', async () => {
    const run: BriefingRun = { skipped: false, written: 0, failed: 0 }
    const tenants = (await deps.db.anonymous((sql) => sql.query<{ id: string; timezone: string }>('SELECT id, timezone FROM list_active_tenants()'))).rows
    for (const tenant of tenants) {
      for (const harnessId of HARNESS_IDS) {
        try {
          run.written += await runHarness(tenant, harnessId)
        } catch (error) {
          run.failed += 1
          options.onError?.(tenant.id, error)
        }
      }
    }
    return run
  })
  return done ?? { skipped: true, written: 0, failed: 0 }

  async function runHarness(tenant: { id: string; timezone: string }, harnessId: (typeof HARNESS_IDS)[number]): Promise<number> {
    const { config, crews } = await deps.db.tenant(tenant.id, async (sql) => ({
      config: await currentHarness(sql, harnessId),
      crews: (await sql.query<{ id: string }>(`SELECT id FROM workspace_records WHERE collection = 'crews' AND NOT deleted ORDER BY id`)).rows.map((row) => row.id),
    }))
    let written = 0
    for (const cadence of config.cadences) {
      const slot = cadence.enabled ? lastSlot(cadence.cron, tenant.timezone, now, options.lookbackMinutes ?? 60) : null
      if (!slot) continue
      for (const crewId of harnessId === 'worker' ? crews : ['']) {
        // Checked first so a slot that is already written does not pay for a model call.
        const exists = await deps.db.tenant(tenant.id, (sql) => sql.query('SELECT 1 FROM briefings WHERE harness_id = $1 AND cadence = $2 AND audience = $3 AND period_key = $4', [harnessId, cadence.id, crewId, slot]))
        if (exists.rows.length) continue
        const made = await generateBriefing(deps, { tenantId: tenant.id, timezone: tenant.timezone, role: 'scheduler', userId: 'scheduler', harnessId, cadence: cadence.id, crewId, periodKey: slot })
        if (made) written += 1
      }
    }
    return written
  }
}
