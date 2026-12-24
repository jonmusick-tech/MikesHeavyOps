import { localParts } from './time'
import { proposalStore } from './db/proposals'
import type { Db, Sql } from './db/types'
import type { WeatherAdapter } from './adapters/weather'
import { makeBriefing, type BriefingFacts } from './harnesses/briefing'
import { DEFAULT_HARNESS, HARNESS_RANK, ROLE_HARNESS } from './harnesses/config'
import type { AiGateway } from './harnesses/gateway'
import type { Briefing, HarnessConfig, HarnessId } from './shared/typesOps'
import { capLevel, readCaps, readSpend, type CapDefaults } from './usage/meter'
import type { Scope } from './workspace/scope'
import { loadState } from './workspace/state'

export async function currentHarness(sql: Sql, id: HarnessId): Promise<HarnessConfig> {
  const { rows } = await sql.query<{ config: HarnessConfig }>('SELECT config FROM harness_versions WHERE harness_id = $1 ORDER BY revision DESC LIMIT 1', [id])
  return rows[0]?.config ?? DEFAULT_HARNESS[id]
}

/** Own tier and below, plus any higher tier the matching view capability opens up. */
export function maySeeHarness(scope: Scope, id: HarnessId): boolean {
  if (HARNESS_RANK[id] <= HARNESS_RANK[ROLE_HARNESS[scope.role]]) return true
  return id === 'site-boss' ? scope.can('view.crews') : id === 'super' ? scope.can('view.lookahead') : id === 'pm' ? scope.can('see.margin') : scope.can('do.admin')
}

/** A briefing is written once and read by several roles. Any line with a dollar figure is dropped for a reader who may not see one. */
export function readableBriefing(briefing: Briefing, scope: Scope): Briefing {
  const allowed = briefing.harnessId === 'pm' ? scope.can('see.margin') : briefing.harnessId === 'admin' ? true : scope.can('see.cost')
  return allowed ? briefing : { ...briefing, lines: briefing.lines.filter((row) => !/\$\s?\d/.test(row.text + row.textEs)) }
}

export interface BriefingDeps {
  db: Db
  gateway: AiGateway
  weather: WeatherAdapter
  caps: CapDefaults
}

export async function generateBriefing(
  deps: BriefingDeps,
  input: { tenantId: string; timezone: string; role: string; userId: string; harnessId: HarnessId; cadence: string; crewId: string; periodKey: string | null },
): Promise<Briefing | null> {
  const { tenantId, timezone } = input
  const local = localParts(timezone)
  const loaded = await deps.db.tenant(tenantId, async (sql) => {
    const caps = await readCaps(sql, deps.caps)
    const spend = await readSpend(sql, local.date, local.date.slice(0, 7))
    const access = await sql.query<{ summary: string; actor: string }>(
      `SELECT 'Users or permissions changed' AS summary, actor FROM audit_log
       WHERE type = 'workspace.changes' AND detail->'applied' @? '$[*] ? (@.collection == "users" || @.id == "rbac")' ORDER BY seq DESC LIMIT 3`,
    )
    return { config: await currentHarness(sql, input.harnessId), state: await loadState(sql), spend: { ...spend, caps, level: capLevel(spend, caps) }, accessChanges: access.rows }
  })
  const { config, ...rest } = loaded
  const site = rest.state.jobs.find((row) => row.site)?.site ?? rest.state.company
  const forecast = site ? await deps.weather.forecast(site.lat, site.lon, local.date) : null
  // From mid-afternoon on, the shift a worker needs to hear about is the next one.
  const facts: BriefingFacts = { ...rest, forecast, crewId: input.crewId, nextShift: local.hour >= 14 }
  return makeBriefing(
    { gateway: deps.gateway, proposals: proposalStore(deps.db, tenantId) },
    { caller: { tenantId, timezone, role: input.role }, userId: input.userId, config, cadence: input.cadence, facts, periodKey: input.periodKey },
  )
}
