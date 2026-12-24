import type { Db, Sql } from '../db/types'
import type { CapLevel } from '../shared/lib/economics'
import type { SpendCaps, UsageKind } from '../shared/typesOps'
import { localDate } from '../time'

export interface CallIdentity {
  tenantId: string
  timezone: string
  role: string
  harnessId: string
  kind: UsageKind
  provider: string
  model: string
}

export interface CallUsage {
  costUsd: number
  inputTokens?: number
  cachedTokens?: number
  outputTokens?: number
  audioSeconds?: number
  storageBytes?: number
  messages?: number
}

export interface Reservation {
  /** Known usage. The ledger row is written and the unused part of the reserve is returned. */
  settle(usage: CallUsage): Promise<void>
  /** `error` means the provider did not bill us. `unknown` means it may have, so the whole reserve is charged. */
  fail(outcome: 'error' | 'unknown'): Promise<void>
}

export interface UsageMeter {
  level(tenantId: string, timezone: string): Promise<CapLevel>
  /** Null when the call does not fit under the daily or monthly cap. */
  reserve(call: CallIdentity, ceilingUsd: number): Promise<Reservation | null>
  /** Cost that has already happened and cannot be refused, such as a stored file. */
  record(sql: Sql, call: CallIdentity, usage: CallUsage): Promise<void>
}

export interface CapDefaults {
  dailyUsd: number
  monthlyUsd: number
}

export async function readCaps(sql: Sql, defaults: CapDefaults): Promise<SpendCaps> {
  const { rows } = await sql.query<SpendCaps>(
    `SELECT daily_usd::float8 AS "dailyUsd", monthly_usd::float8 AS "monthlyUsd", soft_alert_pct::float8 AS "softAlertPct", hard_alert_pct::float8 AS "hardAlertPct" FROM spend_caps`,
  )
  return rows[0] ?? { ...defaults, softAlertPct: 70, hardAlertPct: 90 }
}

export async function readSpend(sql: Sql, day: string, month: string): Promise<{ today: number; month: number }> {
  const { rows } = await sql.query<{ period: string; spent: number }>('SELECT period, spent_usd::float8 AS spent FROM usage_periods WHERE period IN ($1, $2)', [day, month])
  const of = (period: string) => rows.find((row) => row.period === period)?.spent ?? 0
  return { today: of(day), month: of(month) }
}

export function capLevel(spend: { today: number; month: number }, caps: SpendCaps): CapLevel {
  const pct = (spent: number, cap: number) => (cap > 0 ? (spent / cap) * 100 : 100)
  const worst = Math.max(pct(spend.today, caps.dailyUsd), pct(spend.month, caps.monthlyUsd))
  return worst >= 100 ? 'capped' : worst >= caps.hardAlertPct ? 'hard' : worst >= caps.softAlertPct ? 'soft' : 'ok'
}

export function createMeter(db: Db, defaults: CapDefaults): UsageMeter {
  /** Always day then month, so two calls lock the same rows in the same order. */
  async function lock(sql: Sql, tenantId: string, day: string, month: string) {
    await sql.query('INSERT INTO usage_periods (tenant_id, period) VALUES ($1, $2), ($1, $3) ON CONFLICT DO NOTHING', [tenantId, day, month])
    const { rows } = await sql.query<{ period: string; spent: number; reserved: number }>(
      `SELECT period, spent_usd::float8 AS spent, reserved_usd::float8 AS reserved FROM usage_periods WHERE period IN ($1, $2) ORDER BY length(period) DESC FOR UPDATE`,
      [day, month],
    )
    return { day: rows[0], month: rows[1] }
  }

  async function book(sql: Sql, call: CallIdentity, usage: CallUsage, outcome: string, day: string, month: string, release: number): Promise<void> {
    await lock(sql, call.tenantId, day, month)
    await sql.query('UPDATE usage_periods SET spent_usd = spent_usd + $3, reserved_usd = greatest(0, reserved_usd - $4) WHERE period IN ($1, $2)', [day, month, usage.costUsd, release])
    await sql.query(
      `INSERT INTO usage_ledger (tenant_id, role, harness_id, provider, model, kind, input_tokens, cached_tokens, output_tokens, audio_seconds, storage_bytes, messages, estimated_cost_usd, outcome, month)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [call.tenantId, call.role, call.harnessId, call.provider, call.model, call.kind, usage.inputTokens ?? 0, usage.cachedTokens ?? 0, usage.outputTokens ?? 0, usage.audioSeconds ?? 0, usage.storageBytes ?? 0, usage.messages ?? 0, usage.costUsd, outcome, month],
    )
    const caps = await readCaps(sql, defaults)
    const spend = await readSpend(sql, day, month)
    for (const [period, spent, cap] of [[day, spend.today, caps.dailyUsd], [month, spend.month, caps.monthlyUsd]] as const) {
      for (const [threshold, pct] of [['soft', caps.softAlertPct], ['hard', caps.hardAlertPct]] as const) {
        if (spent < (cap * pct) / 100 || spent === 0) continue
        // The primary key makes this once per period and threshold, whoever gets here first.
        await sql.query('INSERT INTO usage_alerts (tenant_id, period, threshold, spent_usd, cap_usd) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING', [call.tenantId, period, threshold, spent, cap])
      }
    }
  }

  const periods = (timezone: string) => {
    const day = localDate(timezone)
    return { day, month: day.slice(0, 7) }
  }

  return {
    level: (tenantId, timezone) =>
      db.tenant(tenantId, async (sql) => {
        const { day, month } = periods(timezone)
        return capLevel(await readSpend(sql, day, month), await readCaps(sql, defaults))
      }),

    async reserve(call, ceilingUsd) {
      const { day, month } = periods(call.timezone)
      const id = await db.tenant(call.tenantId, async (sql) => {
        await lock(sql, call.tenantId, day, month)
        // A process that died mid-call leaves its reserve behind. Give it back after ten minutes, longer than any call can take.
        const stale = await sql.query<{ day: string; month: string; usd: number }>(
          `DELETE FROM usage_reservations WHERE created_at < now() - interval '10 minutes' RETURNING day, month, usd::float8 AS usd`,
        )
        for (const row of stale.rows) await sql.query('UPDATE usage_periods SET reserved_usd = greatest(0, reserved_usd - $3) WHERE period IN ($1, $2)', [row.day, row.month, row.usd])
        const rows = await lock(sql, call.tenantId, day, month)
        const caps = await readCaps(sql, defaults)
        const fits = (row: { spent: number; reserved: number }, cap: number) => row.spent + row.reserved + ceilingUsd <= cap
        if (!fits(rows.day, caps.dailyUsd) || !fits(rows.month, caps.monthlyUsd)) return null
        await sql.query('UPDATE usage_periods SET reserved_usd = reserved_usd + $3 WHERE period IN ($1, $2)', [day, month, ceilingUsd])
        const saved = await sql.query<{ id: string }>('INSERT INTO usage_reservations (tenant_id, day, month, usd) VALUES ($1, $2, $3, $4) RETURNING id', [call.tenantId, day, month, ceilingUsd])
        return saved.rows[0].id
      })
      if (!id) return null
      const close = (usage: CallUsage, outcome: string) =>
        db.tenant(call.tenantId, async (sql) => {
          await lock(sql, call.tenantId, day, month)
          const { rowCount } = await sql.query('DELETE FROM usage_reservations WHERE id = $1', [id])
          await book(sql, call, usage, outcome, day, month, rowCount ? ceilingUsd : 0)
        })
      return {
        settle: (usage) => close(usage, 'ok'),
        fail: (outcome) => close({ costUsd: outcome === 'unknown' ? ceilingUsd : 0 }, outcome),
      }
    },

    async record(sql, call, usage) {
      const { day, month } = periods(call.timezone)
      await book(sql, call, usage, 'ok', day, month, 0)
    },
  }
}
