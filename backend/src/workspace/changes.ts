import { isDeepStrictEqual } from 'node:util'
import type { Sql } from '../db/types'
import { ApiError } from '../http/errors'
import { requireOpenShift } from '../location/guard'
import { revokeUserSessions } from '../auth/sessions'
import { equipmentHourlyRate } from '../shared/lib/calc'
import { normalizeRbac } from '../shared/lib/rbac'
import { distill } from '../shared/lib/voice/distill'
import type { AppState, Employee } from '../shared/types'
import type { GeoStamp, SpendCaps } from '../shared/typesOps'
import { inTimezone } from '../time'
import { canRead, isOwn, isOwnTimecard, SETTINGS_WRITE, WRITE_CAPS, type Meta } from './access'
import { audit } from './audit'
import { hiddenPaths, maskValue, restoreHidden } from './masking'
import { geoSchema, schemaFor, type Collection, type RecordValue } from './schemas'
import type { Scope } from './scope'
import { loadState } from './state'

export interface Change {
  collection: Collection
  id: string
  op: 'upsert' | 'delete'
  value?: RecordValue
  /** Version the client last saw. When sent, a record that moved on since is refused instead of overwritten. */
  baseVersion?: number
}

export interface Rejection {
  collection: Collection
  id: string
  code: string
  message: string
}

export interface ChangeResult {
  version: number
  applied: number
  rejected: Rejection[]
}

interface Stored extends Meta {
  value: RecordValue
  version: number
  deleted: boolean
}

interface Accepted {
  value: RecordValue
  geo?: { stamp: GeoStamp; shiftId: string }
  after?: (sql: Sql) => Promise<void>
}

/** Collections whose record can carry where a person was. The position is stored in capture_locations, never in the jsonb. */
export const GEO_COLLECTIONS = new Set<Collection>(['flags', 'voiceLog', 'attachments'])

const refuse = (code: string, message: string) => new ApiError(422, code, message)
const appendOnly = (what: string) => refuse('append_only', `${what} can be added to, not changed.`)

const rowsOf = (value: unknown): RecordValue[] => (Array.isArray(value) ? value.filter((row): row is RecordValue => typeof row === 'object' && row !== null) : [])
const same = (a: unknown, b: unknown) => isDeepStrictEqual(a ?? null, b ?? null)
const clampTime = (value: unknown) => (typeof value === 'string' && Date.parse(value) <= Date.now() + 120_000 ? value : new Date().toISOString())

export async function applyChanges(sql: Sql, scope: Scope, changes: Change[]): Promise<ChangeResult> {
  await sql.query('INSERT INTO workspace_heads (tenant_id) VALUES ($1) ON CONFLICT DO NOTHING', [scope.tenantId])
  const head = await sql.query<{ version: string }>('SELECT version FROM workspace_heads WHERE tenant_id = $1 FOR UPDATE', [scope.tenantId])
  const current = Number(head.rows[0].version)

  const existing = await sql.query<{ collection: string; id: string; value: RecordValue; version: string; deleted: boolean; createdBy: string }>(
    `SELECT collection, id, value, version, deleted, created_by AS "createdBy" FROM workspace_records
     WHERE (collection, id) IN (SELECT * FROM unnest($1::text[], $2::text[]))`,
    [changes.map((row) => row.collection), changes.map((row) => row.id)],
  )
  const stored = new Map<string, Stored>(existing.rows.map((row) => [`${row.collection}/${row.id}`, { ...row, version: Number(row.version) }]))
  const writer = new Writer(sql, scope)
  const version = current + 1
  const rejected: Rejection[] = []
  const applied: { collection: Collection; id: string; op: string }[] = []

  // Voice records go first: an approval in this batch has to be on the ledger before the change order that cites it.
  const ordered = [...changes].sort((a, b) => Number(b.collection === 'voiceLog') - Number(a.collection === 'voiceLog'))
  for (const change of ordered) {
    const { collection, id } = change
    const key = `${collection}/${id}`
    const before = stored.get(key)
    try {
      if (change.baseVersion !== undefined && before && before.version > change.baseVersion && !GEO_COLLECTIONS.has(collection)) {
        throw refuse('conflict', 'Somebody else changed this record. Reload it and try again.')
      }
      if (change.op === 'delete') {
        if (!before || before.deleted) continue
        const after = await writer.remove(collection, id, before)
        await sql.query('UPDATE workspace_records SET deleted = true, version = $3, updated_by = $4, updated_at = now() WHERE collection = $1 AND id = $2', [collection, id, version, scope.id])
        await after?.()
        stored.set(key, { ...before, deleted: true, version })
      } else {
        const next = await writer.upsert(change, before)
        await sql.query(
          `INSERT INTO workspace_records (tenant_id, collection, id, value, version, created_by, updated_by) VALUES ($1, $2, $3, $4::jsonb, $5, $6, $6)
           ON CONFLICT (tenant_id, collection, id) DO UPDATE SET value = excluded.value, version = excluded.version, updated_by = excluded.updated_by, updated_at = now(), deleted = false`,
          [scope.tenantId, collection, id, JSON.stringify(next.value), version, scope.id],
        )
        if (next.geo) {
          const { stamp, shiftId } = next.geo
          await sql.query(
            `INSERT INTO capture_locations (tenant_id, collection, record_id, shift_id, captured_at, latitude, longitude, accuracy_m, source)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [scope.tenantId, collection, id, shiftId, stamp.capturedAt, stamp.latitude, stamp.longitude, stamp.accuracyM, stamp.source],
          )
        }
        await next.after?.(sql)
        stored.set(key, { value: next.value, version, deleted: false, createdBy: before?.createdBy ?? scope.id })
      }
      applied.push({ collection, id, op: change.op })
    } catch (error) {
      // Only a deliberate refusal is reported per record. A database error has aborted the transaction and must fail the batch.
      if (!(error instanceof ApiError)) throw error
      rejected.push({ collection, id, code: error.code, message: error.message })
    }
  }

  if (applied.length) {
    await sql.query('UPDATE workspace_heads SET version = $2 WHERE tenant_id = $1', [scope.tenantId, version])
    await audit(sql, scope, 'workspace.changes', `${applied.length} record${applied.length === 1 ? '' : 's'} changed`, { version, applied })
  }
  if (rejected.length) await audit(sql, scope, 'workspace.rejected', `${rejected.length} change${rejected.length === 1 ? '' : 's'} refused`, { rejected: rejected.map(({ message: _message, ...row }) => row) })
  return { version: applied.length ? version : current, applied: applied.length, rejected }
}

class Writer {
  private readonly sql: Sql
  private readonly scope: Scope
  private state: Promise<AppState> | undefined

  constructor(sql: Sql, scope: Scope) {
    this.sql = sql
    this.scope = scope
  }

  private rates(): Promise<AppState> {
    this.state ??= loadState(this.sql, ['employees', 'laborClasses', 'equipment', 'materials', 'crews', 'tasks', 'jobs'])
    return this.state
  }

  async remove(collection: Collection, id: string, before: Stored): Promise<(() => Promise<void>) | undefined> {
    if (collection === 'settings') throw refuse('append_only', 'Settings can be changed, not deleted.')
    const caps = WRITE_CAPS[collection].remove
    if (!caps.length) throw refuse('append_only', 'This record is kept as evidence and cannot be deleted.')
    if (!this.scope.any(...caps) || !canRead(collection, id, before.value, before, this.scope)) throw refuse('forbidden', 'Your role cannot delete this.')
    if (collection === 'users') {
      await this.keepAnAdmin(id)
      return async () => {
        await this.sql.query('UPDATE memberships SET active = false, updated_at = now() WHERE user_id = $1', [id])
        await revokeUserSessions(this.sql, id)
      }
    }
    return undefined
  }

  async upsert(change: Change, found: Stored | undefined): Promise<Accepted> {
    const { collection, id } = change
    const { scope } = this
    if (!change.value) throw refuse('invalid', 'A value is required.')
    const schema = schemaFor(collection, id)
    if (!schema) throw refuse('invalid', 'There is no setting with that name.')
    if (collection !== 'settings' && change.value.id !== id) throw refuse('invalid', 'The id inside the value does not match.')

    const before = found && !found.deleted ? found : undefined
    if (found?.deleted && GEO_COLLECTIONS.has(collection)) throw appendOnly('Evidence')
    if (before && !canRead(collection, id, before.value, before, scope)) throw refuse('forbidden', 'Your role cannot change this.')
    if (!before && collection === 'estimates' && !scope.can('see.margin')) throw refuse('forbidden', 'Your role cannot change this.')

    const incoming = { ...change.value }
    const geo = GEO_COLLECTIONS.has(collection) ? incoming.geo : undefined
    if (GEO_COLLECTIONS.has(collection)) incoming.geo = null

    const paths = hiddenPaths(collection, id, scope, before !== undefined && isOwn(collection, before.value, before, scope))
    const allowed = this.authorize(collection, id, incoming, before, paths)
    const restored = restoreHidden(allowed, before?.value, paths, (path) => (path.includes('.values.') || path === 'email' ? undefined : /Date$|owner$|notes$|detail$/.test(path) ? '' : 0))
    const filled = await this.fill(collection, restored, before?.value)

    const parsed = schema.safeParse(filled)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw refuse('invalid', `${issue.path.join('.') || 'value'}: ${issue.message}`.slice(0, 300))
    }
    const value = parsed.data as RecordValue
    const accepted: Accepted = { value, after: await this.effects(collection, id, value, before) }

    if (geo !== undefined && geo !== null && !before) {
      const stamp = geoSchema.safeParse(geo)
      if (!stamp.success) throw refuse('invalid', 'geo: is not a valid position')
      accepted.geo = { stamp: stamp.data, shiftId: await requireOpenShift(this.sql, scope, stamp.data) }
    }
    return accepted
  }

  /** Decides who may write, and enforces the parts of a record nobody may rewrite. */
  private authorize(collection: Collection, id: string, value: RecordValue, before: Stored | undefined, paths: string[]): RecordValue {
    const { scope } = this
    const no = refuse('forbidden', 'Your role cannot change this.')
    if (collection === 'settings') {
      if (!scope.any(...(SETTINGS_WRITE[id] ?? ['do.admin']))) throw no
      return id === 'rbac' ? (normalizeRbac(value) as unknown as RecordValue) : value
    }
    const full = scope.any(...WRITE_CAPS[collection].upsert)
    const mine = before ? isOwn(collection, before.value, before, scope) : false

    switch (collection) {
      case 'tasks': {
        if (full) return value
        if (!before || !scope.can('do.ownWork') || !scope.crewIds.has(String(before.value.crewId))) throw no
        const open = ['status', 'startedAt', 'finishedAt']
        const extra = Object.keys(value).filter((key) => !open.includes(key) && !same(value[key], before.value[key]))
        if (extra.length) throw refuse('field_forbidden', `You can change status and start or finish time, not ${extra.join(', ')}.`)
        const next = { ...before.value }
        for (const key of open) if (key in value) next[key] = value[key]
        return next
      }
      case 'timecards':
        if (full) return value
        if (!scope.can('do.ownWork') || !isOwnTimecard(value, scope) || (before && !isOwnTimecard(before.value, scope))) throw refuse('forbidden', 'You can only post your own hours.')
        return value
      case 'fieldNotes':
      case 'safety':
        if (full) return value
        if (!scope.can('do.ownWork') || (before && !mine)) throw no
        if (collection === 'safety' && before?.value.status === 'Open' && value.status === 'Closed') throw refuse('field_forbidden', 'Your role cannot close a safety record.')
        return collection === 'fieldNotes' ? { ...value, author: before?.value.author ?? scope.name } : value
      case 'voiceLog':
        return this.voice(value, before, paths, full || mine)
      case 'flags':
        return this.flag(value, before, full, mine)
      case 'attachments':
        return this.attachment(value, before, full || mine)
      default:
        if (!full) throw no
        if (collection === 'equipment' && !before && !scope.any('do.onboard', 'do.fleet')) throw no
        if (collection === 'workOrders' && before && !scope.can('do.fleet')) throw no
        if (collection === 'tmTickets' && value.status === 'Approved' && before?.value.status !== 'Approved' && !scope.can('do.approveCO')) throw refuse('field_forbidden', 'Your role cannot approve a T&M ticket.')
        return value
    }
  }

  /** Keeps every stored entry, adds new ones under the caller's name, and refuses an edited copy of an old one. */
  private append(key: string, value: RecordValue, before: RecordValue | undefined, masked: RecordValue | undefined): { all: RecordValue[]; added: RecordValue[] } {
    const kept = rowsOf(before?.[key])
    const shown = rowsOf(masked?.[key])
    const added: RecordValue[] = []
    for (const row of rowsOf(value[key])) {
      if (kept.some((old, i) => same(old, row) || same(shown[i], row))) continue
      if (kept.some((old) => old.at === row.at && old.by === row.by && old.fieldId === row.fieldId && old.flagId === row.flagId)) throw appendOnly('History')
      added.push({ ...row, by: this.scope.name, at: clampTime(row.at) })
    }
    return { all: [...kept, ...added], added }
  }

  private freeze(value: RecordValue, before: RecordValue, masked: RecordValue, keys: string[], what: string): void {
    for (const key of keys) if (!same(value[key], before[key]) && !same(value[key], masked[key])) throw appendOnly(what)
  }

  private extend(value: RecordValue, before: RecordValue): string[] {
    return [...new Set([...(before.attachmentIds as string[]), ...(Array.isArray(value.attachmentIds) ? (value.attachmentIds as string[]) : [])])]
  }

  private voice(value: RecordValue, before: Stored | undefined, paths: string[], allowed: boolean): RecordValue {
    const { scope } = this
    if (!before) {
      if (!scope.can('do.ownWork')) throw refuse('forbidden', 'Your role cannot change this.')
      return {
        ...value,
        authorId: scope.employeeId || scope.id, authorName: scope.name, authorRole: scope.role,
        resolutions: this.append('resolutions', value, undefined, undefined).all,
        decisions: this.append('decisions', value, undefined, undefined).all,
      }
    }
    if (!allowed) throw refuse('forbidden', 'Your role cannot change this.')
    const masked = maskValue(before.value, paths)
    const frozen = Object.keys({ ...before.value, ...value }).filter((key) => !['resolutions', 'decisions', 'attachmentIds', 'geo'].includes(key))
    this.freeze(value, before.value, masked, frozen, 'A voice record')
    return {
      ...before.value,
      attachmentIds: this.extend(value, before.value),
      resolutions: this.append('resolutions', value, before.value, masked).all,
      decisions: this.append('decisions', value, before.value, masked).all,
    }
  }

  private flag(value: RecordValue, before: Stored | undefined, triage: boolean, mine: boolean): RecordValue {
    const { scope } = this
    if (!before) {
      const history = this.append('history', value, undefined, undefined).all
      if (!triage && (value.status !== 'new' || history.some((row) => row.status !== 'new'))) throw refuse('field_forbidden', 'A new flag starts as new.')
      if (value.status !== history.at(-1)?.status) throw refuse('invalid', 'status: does not match the last history entry')
      return { ...value, history, at: clampTime(value.at), reporterId: scope.employeeId || scope.id, reportedBy: scope.name, reportedRole: scope.role }
    }
    if (!triage && !mine) throw refuse('forbidden', 'Your role cannot change this.')
    this.freeze(value, before.value, before.value, ['number', 'at', 'title', 'detail', 'reporterId', 'reportedBy', 'reportedRole', 'voiceId'], 'A flag')
    const { all: history, added } = this.append('history', value, before.value, undefined)
    const status = history.at(-1)?.status
    if (!same(value.status, before.value.status) && !added.length) throw refuse('invalid', 'status: needs a history entry')
    const attachmentIds = this.extend(value, before.value)
    if (triage) return { ...before.value, ...value, history, status, attachmentIds }
    const extra = Object.keys(value).filter((key) => !['history', 'attachmentIds', 'geo'].includes(key) && !same(value[key], before.value[key]))
    if (extra.length || status !== before.value.status) throw refuse('field_forbidden', 'You can add a note or a photo to your flag. A site boss moves it along.')
    return { ...before.value, history, attachmentIds }
  }

  private attachment(value: RecordValue, before: Stored | undefined, allowed: boolean): RecordValue {
    const { scope } = this
    if (!before) return { ...value, addedBy: scope.name, addedRole: scope.role, capturedAt: clampTime(value.capturedAt) }
    if (!allowed) throw refuse('forbidden', 'Your role cannot change this.')
    this.freeze(value, before.value, before.value, ['name', 'mime', 'bytes', 'kind', 'capturedAt', 'addedBy', 'addedRole'], 'An attachment')
    if (before.value.sha256 !== null && !same(value.sha256, before.value.sha256)) throw appendOnly('An attachment hash')
    return { ...before.value, sha256: value.sha256, links: value.links, storage: value.storage, thumb: before.value.thumb || value.thumb }
  }

  /** A caller who cannot see a rate does not get to set one either. New lines are priced from the tenant's own rate book. */
  private async fill(collection: Collection, value: RecordValue, before: RecordValue | undefined): Promise<RecordValue> {
    const { scope } = this
    if (collection === 'timecards' && !scope.can('see.pay')) {
      const state = await this.rates()
      const old = new Map(rowsOf(before?.lines).map((row) => [row.id, row]))
      const lines = rowsOf(value.lines).map((line) => {
        const last = old.get(line.id)
        const person: Employee | undefined = state.rateBook.employees.find((row) => row.id === line.employeeId)
        const klass = state.rateBook.laborClasses.find((row) => row.id === person?.laborClassId)
        const unit = state.equipment.find((row) => row.id === line.equipmentId)
        const samePerson = last?.employeeId === line.employeeId
        const sameUnit = last?.equipmentId === line.equipmentId
        return {
          ...line,
          laborClassId: person?.laborClassId ?? line.laborClassId,
          laborRate: samePerson && last ? last.laborRate : (klass?.baseRate ?? 0),
          burdenPct: samePerson && last ? last.burdenPct : (klass?.burdenPct ?? 0),
          equipRate: sameUnit && last ? last.equipRate : unit ? equipmentHourlyRate(unit) : 0,
        }
      })
      return before ? { ...value, lines } : { ...value, lines, laborRate: 0, burdenPct: 0, equipRate: 0 }
    }
    if (collection === 'tmTickets' && !scope.can('see.cost')) {
      const state = await this.rates()
      const price = (key: string, ref: string, field: string, rate: (id: unknown) => number) => {
        const old = new Map(rowsOf(before?.[key]).map((row) => [row.id, row]))
        return rowsOf(value[key]).map((row) => ({ ...row, [field]: old.get(row.id)?.[ref] === row[ref] ? old.get(row.id)?.[field] : rate(row[ref]) }))
      }
      return {
        ...value,
        labor: price('labor', 'employeeId', 'rate', (id) => {
          const person = state.rateBook.employees.find((row) => row.id === id)
          return state.rateBook.laborClasses.find((row) => row.id === person?.laborClassId)?.baseRate ?? 0
        }),
        equipment: price('equipment', 'equipmentId', 'rate', (id) => {
          const unit = state.equipment.find((row) => row.id === id)
          return unit ? equipmentHourlyRate(unit) : 0
        }),
        materials: price('materials', 'materialId', 'unitCost', (id) => state.rateBook.materials.find((row) => row.id === id)?.unitCost ?? 0),
      }
    }
    if (collection === 'voiceLog' && !before && !scope.can('see.margin') && rowsOf(value.distilledFields).some((row) => row.kind === 'change-order')) {
      // The browser priced this from masked rates, so its number is wrong. The server prices it again from the real ones.
      const state = await this.rates()
      const result = inTimezone(scope.timezone, () => distill({ transcript: String(value.rawTranscript), state, jobId: String(value.jobId), taskId: String(value.taskId), authorId: String(value.authorId) }))
      const amount = result.fields.find((row) => row.kind === 'change-order')?.values.amount ?? 0
      return { ...value, distilledFields: rowsOf(value.distilledFields).map((row) => (row.kind === 'change-order' ? { ...row, values: { ...(row.values as RecordValue), amount } } : row)) }
    }
    return value
  }

  private async effects(collection: Collection, id: string, value: RecordValue, before: Stored | undefined): Promise<Accepted['after']> {
    const { scope } = this
    if (collection === 'voiceLog') {
      const fields = new Set(rowsOf(value.distilledFields).map((row) => row.id))
      const decided = rowsOf(value.decisions).slice(rowsOf(before?.value.decisions).length)
      if (decided.some((row) => !fields.has(row.fieldId))) throw refuse('invalid', 'decisions: there is no such proposal')
      // Every decision lands on the ledger under the signed-in person, whether or not the client also called /approvals.
      return async (sql) => {
        for (const row of decided) await recordApproval(sql, scope, { voiceId: id, fieldId: String(row.fieldId), status: String(row.status), values: row.values as RecordValue })
      }
    }
    if (collection === 'changeOrders' && value.voiceId && value.voiceId !== before?.value.voiceId) {
      const { rows } = await this.sql.query<{ status: string }>(
        `SELECT DISTINCT ON (a.field_id) a.status FROM approvals a
         JOIN workspace_records v ON v.tenant_id = a.tenant_id AND v.collection = 'voiceLog' AND v.id = a.voice_id
         WHERE a.voice_id = $1 AND EXISTS (SELECT 1 FROM jsonb_array_elements(v.value->'distilledFields') f WHERE f->>'id' = a.field_id AND f->>'kind' = 'change-order')
         ORDER BY a.field_id, a.at DESC, a.id`,
        [value.voiceId],
      )
      if (!rows.some((row) => row.status !== 'dismissed')) throw refuse('approval_required', 'Approve the voice proposal before writing a change order from it.')
    }
    if (collection === 'users') return this.account(id, value)
    if (collection === 'settings' && id === 'spendCaps') return (sql) => writeCaps(sql, scope.tenantId, value as unknown as SpendCaps)
    return undefined
  }

  /** The people list is where an admin manages access, so a change there has to reach the login it belongs to. */
  private async account(id: string, value: RecordValue): Promise<Accepted['after']> {
    const { rows } = await this.sql.query<{ role: string; active: boolean; employeeId: string }>(
      `SELECT m.role, m.active, u.employee_id AS "employeeId" FROM users u JOIN memberships m ON m.tenant_id = u.tenant_id AND m.user_id = u.id WHERE u.id = $1`,
      [id],
    )
    const login = rows[0]
    if (login?.role === 'Admin' && login.active && (value.role !== 'Admin' || !value.active)) await this.keepAnAdmin(id)
    if (value.email) {
      const taken = await this.sql.query('SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2', [value.email, id])
      if (taken.rowCount) throw refuse('invalid', 'email: another user has this address')
    }
    const employeeId = (value.employeeId as string | undefined) ?? login?.employeeId ?? ''
    value.employeeId = employeeId
    return async (sql) => {
      const { tenantId } = this.scope
      if (!login) {
        // No password yet. An operator sets one with `npm run user:password`.
        await sql.query('INSERT INTO users (tenant_id, id, email, name, title, employee_id) VALUES ($1, $2, $3, $4, $5, $6)', [tenantId, id, value.email, value.name, value.title, employeeId])
        await sql.query('INSERT INTO memberships (tenant_id, user_id, role, active) VALUES ($1, $2, $3, $4)', [tenantId, id, value.role, value.active])
        return
      }
      await sql.query('UPDATE users SET email = $2, name = $3, title = $4, employee_id = $5 WHERE id = $1', [id, value.email, value.name, value.title, employeeId])
      if (login.role === value.role && login.active === value.active) return
      await sql.query('UPDATE memberships SET role = $2, active = $3, updated_at = now() WHERE user_id = $1', [id, value.role, value.active])
      if (!value.active) await revokeUserSessions(sql, id)
    }
  }

  private async keepAnAdmin(id: string): Promise<void> {
    const { rowCount } = await this.sql.query(`SELECT 1 FROM memberships WHERE role = 'Admin' AND active AND user_id <> $1`, [id])
    if (!rowCount) throw refuse('last_admin', 'A company needs at least one active administrator.')
  }
}

export async function recordApproval(sql: Sql, scope: Scope, row: { voiceId: string; fieldId: string; status: string; values: RecordValue }): Promise<{ approvalId: string; at: string }> {
  const { rows } = await sql.query<{ id: string; at: Date }>(
    `INSERT INTO approvals (tenant_id, voice_id, field_id, status, "values", approved_by, approver_role) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING id, at`,
    [scope.tenantId, row.voiceId, row.fieldId, row.status, JSON.stringify(row.values), scope.id, scope.role],
  )
  await audit(sql, scope, 'approval', `Voice proposal ${row.status}`, { voiceId: row.voiceId, fieldId: row.fieldId, approvalId: rows[0].id })
  return { approvalId: rows[0].id, at: new Date(rows[0].at).toISOString() }
}

export async function writeCaps(sql: Sql, tenantId: string, caps: SpendCaps): Promise<void> {
  await sql.query(
    `INSERT INTO spend_caps (tenant_id, daily_usd, monthly_usd, soft_alert_pct, hard_alert_pct) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (tenant_id) DO UPDATE SET daily_usd = excluded.daily_usd, monthly_usd = excluded.monthly_usd,
       soft_alert_pct = excluded.soft_alert_pct, hard_alert_pct = excluded.hard_alert_pct, updated_at = now()`,
    [tenantId, caps.dailyUsd, caps.monthlyUsd, caps.softAlertPct, caps.hardAlertPct],
  )
}
