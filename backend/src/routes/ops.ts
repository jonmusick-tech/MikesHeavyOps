import { z } from 'zod'
import { ProviderError } from '../adapters/http'
import { toE164, type SmsAdapter } from '../adapters/sms'
import type { WeatherAdapter } from '../adapters/weather'
import type { Db } from '../db/types'
import { ApiError, invalid } from '../http/errors'
import type { Router } from '../http/route'
import { solveCrewLoad } from '../shared/lib/opt/crewload'
import { solveCuts } from '../shared/lib/opt/cutstock'
import { ownedClasses, solveTakt } from '../shared/lib/opt/takt'
import type { Employee, Equipment } from '../shared/types'
import type { CutInputs, SpendCaps } from '../shared/typesOps'
import { localDate } from '../time'
import { capLevel, readCaps, readSpend, type CapDefaults, type UsageMeter } from '../usage/meter'
import { smsCost, smsSegments } from '../usage/pricing'
import { canRead } from '../workspace/access'
import { audit } from '../workspace/audit'
import { applyChanges } from '../workspace/changes'
import { crewLoadSchema, cutSchema, ID, spendCapsSchema, taktSchema } from '../workspace/schemas'

const result = z.record(z.string(), z.unknown())

/** A joint allowance or kerf as long as the stick would never finish cutting. A huge list would block every other request. */
function checkCuts(input: CutInputs): void {
  const longest = Math.max(0, ...input.stocks.map((row) => row.length))
  const usable = longest - input.kerf - input.jointAllowance
  if (longest > 0 && usable < 1) throw invalid('stocks: the longest stick is used up by the kerf and joint allowance.')
  const cuts = input.pieces.reduce((sum, row) => sum + Math.min(500, row.qty) * (longest > 0 ? Math.ceil(row.length / usable) : 1), 0)
  if (cuts > 5000) throw invalid('pieces: more than 5,000 cuts. Split the list.')
}

export function opsRoutes(router: Router, deps: { db: Db; meter: UsageMeter; sms: SmsAdapter | null; weather: WeatherAdapter; caps: CapDefaults }): void {
  const { db, meter, sms } = deps

  router.secure({
    method: 'GET', url: '/v1/usage/summary', tag: 'Operations', summary: 'What the tenant’s AI, text messages, and storage cost.', caps: ['do.admin', 'see.margin'],
    query: z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional() }),
    reply: z.strictObject({
      month: z.string(), totalUsd: z.number(), todayUsd: z.number(), caps: spendCapsSchema, level: z.enum(['ok', 'soft', 'hard', 'capped']),
      byKind: z.array(z.strictObject({ kind: z.enum(['llm', 'stt', 'sms', 'storage']), provider: z.string(), model: z.string(), calls: z.number(), costUsd: z.number() })),
    }),
    handler: ({ scope, query }) =>
      db.tenant(scope.tenantId, async (sql) => {
        const day = localDate(scope.timezone)
        const month = query.month ?? day.slice(0, 7)
        const caps = await readCaps(sql, deps.caps)
        const now = await readSpend(sql, day, day.slice(0, 7))
        const { rows } = await sql.query<{ kind: 'llm' | 'stt' | 'sms' | 'storage'; provider: string; model: string; calls: number; costUsd: number }>(
          `SELECT kind, provider, model, count(*)::int AS calls, sum(estimated_cost_usd)::float8 AS "costUsd" FROM usage_ledger WHERE month = $1 GROUP BY 1, 2, 3 ORDER BY 5 DESC`, [month])
        return { month, totalUsd: rows.reduce((sum, row) => sum + row.costUsd, 0), todayUsd: now.today, caps, level: capLevel(now, caps), byKind: rows }
      }),
  })

  router.secure({
    method: 'PUT', url: '/v1/usage/caps', tag: 'Operations', summary: 'Change spend caps and alert levels.', caps: ['do.admin'], body: spendCapsSchema, reply: spendCapsSchema,
    handler: ({ scope, body }) =>
      db.tenant(scope.tenantId, async (sql) => {
        // Goes through the workspace writer, so the settings record and the table the meter reads cannot disagree.
        const { rejected } = await applyChanges(sql, scope, [{ collection: 'settings', id: 'spendCaps', op: 'upsert', value: body as unknown as Record<string, unknown> }])
        if (rejected[0]) throw new ApiError(422, rejected[0].code, rejected[0].message)
        return body satisfies SpendCaps
      }),
  })

  router.secure({
    method: 'POST', url: '/v1/dispatch/send', tag: 'Operations', summary: 'Text shift sheets to workers. The phone number comes from the crew list, never from the request.', caps: ['do.dispatch', 'do.schedule'], costly: true,
    body: z.strictObject({ notices: z.array(z.strictObject({ id: ID, employeeId: ID, body: z.string().trim().min(1).max(800) })).min(1).max(100) }),
    reply: z.strictObject({ results: z.array(z.strictObject({ id: z.string(), status: z.enum(['sent', 'logged', 'failed']), reason: z.string().optional() })) }),
    handler: async ({ scope, body }) => {
      const people = await db.tenant(scope.tenantId, (sql) =>
        sql.query<{ value: Employee }>(`SELECT value FROM workspace_records WHERE collection = 'employees' AND NOT deleted AND id = ANY($1::text[])`, [body.notices.map((row) => row.employeeId)]))
      const byId = new Map(people.rows.map((row) => [row.value.id, row.value]))
      const results: { id: string; status: 'sent' | 'logged' | 'failed'; reason?: string }[] = []
      for (const notice of body.notices) {
        const person = byId.get(notice.employeeId)
        const visible = person && canRead('employees', person.id, person as unknown as Record<string, unknown>, { createdBy: '' }, scope)
        const phone = visible && person.active ? toE164(person.phone) : null
        if (!phone) {
          results.push({ id: notice.id, status: 'failed', reason: visible ? 'No mobile number on file.' : 'No such active employee.' })
          continue
        }
        if (!sms) {
          results.push({ id: notice.id, status: 'logged', reason: 'No text-message provider is connected.' })
          continue
        }
        const segments = smsSegments(notice.body)
        const costUsd = smsCost(segments)
        const reservation = await meter.reserve({ tenantId: scope.tenantId, timezone: scope.timezone, role: scope.role, harnessId: 'dispatch', kind: 'sms', provider: sms.provider, model: 'sms' }, costUsd)
        if (!reservation) {
          results.push({ id: notice.id, status: 'logged', reason: 'The spend cap is reached.' })
          continue
        }
        try {
          await sms.send(phone, notice.body)
          await reservation.settle({ costUsd, messages: segments })
          results.push({ id: notice.id, status: 'sent' })
        } catch (error) {
          // Not retried. A text that may have gone out must not go out twice.
          const unknown = !(error instanceof ProviderError) || error.billed === 'unknown'
          await reservation.fail(unknown ? 'unknown' : 'error')
          results.push({ id: notice.id, status: 'failed', reason: unknown ? 'The provider did not answer. It may still arrive.' : 'The provider refused it. The number may be wrong or opted out.' })
        }
      }
      const count = (status: string) => results.filter((row) => row.status === status).length
      await db.tenant(scope.tenantId, (sql) => audit(sql, scope, 'dispatch.send', `${count('sent')} texts sent, ${count('logged')} logged, ${count('failed')} failed`, { results: results.map(({ id, status }) => ({ id, status })) }))
      return { results }
    },
  })

  router.secure({
    method: 'GET', url: '/v1/weather', tag: 'Operations', summary: 'Seven-day hourly forecast, cached per site.',
    query: z.object({ lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180) }),
    reply: z.object({ lat: z.number(), lon: z.number(), source: z.enum(['live', 'cached', 'sample']), fetchedAt: z.string(), hours: z.array(z.object({ date: z.string(), hour: z.number(), temp: z.number(), rh: z.number(), dew: z.number(), precip: z.number(), pop: z.number(), wind: z.number(), gust: z.number() })) }),
    handler: ({ scope, query }) => deps.weather.forecast(query.lat, query.lon, localDate(scope.timezone)),
  })

  router.secure({
    method: 'GET', url: '/v1/fleet/latest', tag: 'Operations', summary: '501 until a telematics provider is connected.', caps: ['page.fleet'], reply: result,
    handler: async () => {
      throw new ApiError(501, 'not_connected', 'No telematics provider is connected.')
    },
  })
  router.secure({
    method: 'POST', url: '/v1/erp/sync', tag: 'Operations', summary: '501 until an ERP is connected.', caps: ['do.admin'],
    body: z.strictObject({ fromSeq: z.number().int().min(0), toSeq: z.number().int().min(0) }), reply: z.strictObject({ ackSeq: z.number() }),
    handler: async () => {
      throw new ApiError(501, 'not_connected', 'No accounting system is connected.')
    },
  })

  // The same functions the browser runs. An unreachable option has infinite hours, which JSON writes as null.
  router.secure({
    method: 'POST', url: '/v1/optimize/takt', tag: 'Optimizers', summary: 'Size the machine to the dig.', caps: ['page.optimizers'], costly: true, body: taktSchema, reply: result,
    handler: async ({ scope, body }) => {
      const { rows } = await db.tenant(scope.tenantId, (sql) => sql.query<{ value: Equipment }>(`SELECT value FROM workspace_records WHERE collection = 'equipment' AND NOT deleted`))
      return solveTakt(body, ownedClasses(rows.map((row) => row.value))) as unknown as Record<string, unknown>
    },
  })
  router.secure({
    method: 'POST', url: '/v1/optimize/cutstock', tag: 'Optimizers', summary: 'Cut list with the least waste.', caps: ['page.optimizers'], costly: true, body: cutSchema, reply: result,
    handler: async ({ body }) => {
      checkCuts(body)
      return solveCuts(body) as unknown as Record<string, unknown>
    },
  })
  router.secure({
    method: 'POST', url: '/v1/optimize/crewload', tag: 'Optimizers', summary: 'Cheapest way to recover a slip.', caps: ['page.optimizers'], costly: true, body: crewLoadSchema, reply: result,
    handler: async ({ body }) => solveCrewLoad(body) as unknown as Record<string, unknown>,
  })
}
