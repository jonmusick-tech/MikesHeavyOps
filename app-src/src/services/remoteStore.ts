import { createBlankState } from '../data/seed'
import { normalizeState } from '../lib/migrate'
import { normalizeRbac, roleCan } from '../lib/rbac'
import { toast } from '../lib/toast'
import type { StoreAction } from '../store/actions'
import type { RemoteStore } from '../store/AppStore'
import type { AppState, UserAccount } from '../types'
import type { HarnessConfig, HarnessId, RemoteRow, UsageEvent } from '../typesOps'
import type { Gateway, RecordChange, SessionUser, WorkspaceRecord } from './adapters/gateway'

const TOP = ['jobs', 'estimates', 'tasks', 'gates', 'crews', 'timecards', 'fieldNotes', 'tmTickets', 'changeOrders', 'dispatch', 'equipment', 'workOrders', 'safety', 'haulTickets', 'voiceLog', 'flags', 'attachments', 'savings', 'notices', 'meterReadings', 'fuelEntries', 'users'] as const
const RATES = ['employees', 'laborClasses', 'equipmentClasses', 'materials', 'subcontractors'] as const
const SETTINGS = ['company', 'rbac', 'optimizer', 'economics', 'enabledModules', 'locationPolicy'] as const

/** Numbers the server hides arrive as missing. Zero keeps the arithmetic safe on screens that never show them. */
const HIDDEN: Partial<Record<string, string[]>> = {
  jobs: ['contractValue'],
  changeOrders: ['amount'],
  equipment: ['hourlyRate', 'ownershipRate', 'operatingRate'],
  workOrders: ['partsCost', 'laborCost'],
  laborClasses: ['baseRate', 'burdenPct'],
  equipmentClasses: ['ownershipRate', 'operatingRate'],
  materials: ['unitCost'],
  subcontractors: ['unitCost'],
  haulTickets: ['unitPrice'],
  fuelEntries: ['cost'],
  savings: ['amount'],
  gates: ['exposure'],
  timecards: ['laborRate', 'burdenPct', 'equipRate'],
}
const HIDDEN_ROWS: Partial<Record<string, Record<string, string[]>>> = {
  jobs: { costCodes: ['budgetCost', 'laborBudget', 'burdenBudget', 'equipOwnBudget', 'equipOpBudget', 'permMatBudget', 'constMatBudget', 'subBudget', 'truckBudget'] },
  timecards: { lines: ['laborRate', 'burdenPct', 'equipRate'] },
  tmTickets: { labor: ['rate'], equipment: ['rate'], materials: ['unitCost'] },
}

/** Hidden words, for the same reason. */
const HIDDEN_TEXT: Partial<Record<string, string[]>> = { jobs: ['owner', 'startDate'], savings: ['detail'], safety: ['notes'], users: ['email'] }

type Row = Record<string, unknown> & { id: string }

function fill(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const next = { ...row }
  for (const key of keys) if (typeof next[key] !== 'number') next[key] = 0
  return next
}

/** Voice records are left exactly as sent. They are append-only, so a filled-in blank would come back as a forbidden edit. */
function unmask(collection: string, value: Row): Row {
  const next = fill(value, HIDDEN[collection] ?? [])
  for (const key of HIDDEN_TEXT[collection] ?? []) next[key] ??= ''
  if (collection === 'jobs' && next.site) next.site = { ...fill(next.site as Record<string, unknown>, ['overheadPerDay', 'ldPerDay']), endDate: (next.site as { endDate?: string }).endDate ?? '' }
  for (const [key, columns] of Object.entries(HIDDEN_ROWS[collection] ?? {})) {
    next[key] = Array.isArray(next[key]) ? (next[key] as Record<string, unknown>[]).map((row) => fill(row, columns)) : []
  }
  return next as Row
}

export function stateFromRecords(records: WorkspaceRecord[], user: SessionUser): AppState {
  const base = normalizeState({ ...createBlankState(), rateBook: { employees: [], laborClasses: [], equipmentClasses: [], materials: [], subcontractors: [] }, crews: [], users: [] })
  const state = applyRecords({ ...base, users: [], demoAnchor: '' }, toRows(records))
  return { ...state, users: signedInFirst(state.users, user), previewRole: user.role, actingEmployeeId: user.employeeId, activeJobId: state.jobs[0]?.id ?? '', activeEstimateId: state.estimates[0]?.id ?? '', selectedBidItemId: state.estimates[0]?.bidItems[0]?.id ?? '', selectedActivityId: state.estimates[0]?.bidItems[0]?.activities[0]?.id ?? '' }
}

/** Notes and decisions are signed with the first active user in the caller's role, so that has to be the person signed in. */
function signedInFirst(users: UserAccount[], user: SessionUser): UserAccount[] {
  const me = users.find((row) => row.id === user.id)
  return me ? [me, ...users.filter((row) => row.id !== user.id)] : users
}

export const toRows = (records: WorkspaceRecord[]): RemoteRow[] =>
  records.map((row) => ({ collection: row.collection, id: row.id, value: row.deleted || !row.value ? null : row.collection === 'settings' ? (row.value as Row) : unmask(row.collection, { ...(row.value as Row), id: row.id }) }))

/** Folds server records into a state. The row objects are used as they are, so the next diff sees them as unchanged. */
export function applyRecords(state: AppState, rows: RemoteRow[]): AppState {
  if (!rows.length) return state
  const next: AppState = { ...state, rateBook: { ...state.rateBook } }
  const merge = <T extends { id: string }>(list: T[], changes: RemoteRow[]): T[] => {
    const incoming = new Map(changes.map((row) => [row.id, row.value as T | null]))
    const kept = list.flatMap((row) => {
      const update = incoming.get(row.id)
      incoming.delete(row.id)
      return update === undefined ? [row] : update === null ? [] : [update]
    })
    return [...kept, ...[...incoming.values()].filter((row): row is T => row !== null)]
  }
  const by = new Map<string, RemoteRow[]>()
  for (const row of rows) by.set(row.collection, [...(by.get(row.collection) ?? []), row])
  const lists = next as unknown as Record<string, { id: string }[]>
  const rates = next.rateBook as unknown as Record<string, { id: string }[]>
  for (const key of TOP) if (by.has(key)) lists[key] = merge(lists[key], by.get(key)!)
  for (const key of RATES) if (by.has(key)) rates[key] = merge(rates[key], by.get(key)!)
  for (const { id, value } of by.get('settings') ?? []) {
    if (!value) continue
    if (id === 'rbac') next.rbac = normalizeRbac(value)
    else if (id === 'optimizer') next.optimizer = { ...next.optimizer, ...(value as unknown as Partial<AppState['optimizer']>) }
    else if ((SETTINGS as readonly string[]).includes(id)) Object.assign(next, { [id]: { ...(next[id as 'company'] as object), ...value } })
  }
  return next
}

/** Records are replaced, never mutated, so a changed reference means a changed record. */
export function diffStates(before: AppState, after: AppState): RecordChange[] {
  const changes: RecordChange[] = []
  const compare = (collection: string, a: { id: string }[], b: { id: string }[]) => {
    if (a === b) return
    const held = new Map(a.map((row) => [row.id, row]))
    for (const row of b) {
      if (held.get(row.id) !== row) changes.push({ collection, id: row.id, op: 'upsert', value: row })
      held.delete(row.id)
    }
    for (const id of held.keys()) changes.push({ collection, id, op: 'delete' })
  }
  for (const key of TOP) compare(key, before[key], after[key])
  for (const key of RATES) compare(key, before.rateBook[key], after.rateBook[key])
  for (const key of SETTINGS) if (before[key] !== after[key]) changes.push({ collection: 'settings', id: key, op: 'upsert', value: after[key] })
  return changes
}

const text = (value: unknown) => JSON.stringify(value)

/** True when a difference is just a server record arriving, so it must not be sent back. Without this, two open browsers would echo each other forever. */
export function isArrival(change: RecordChange, row: RemoteRow | undefined): boolean {
  if (!row) return false
  if (change.op === 'delete' || !row.value) return change.op === 'delete' && !row.value
  if (change.collection !== 'settings') return change.value === row.value
  const value = change.value as Record<string, unknown>
  if (change.id === 'rbac') return text(value) === text(normalizeRbac(row.value))
  return Object.entries(row.value).every(([key, sent]) => text(value[key]) === text(sent))
}

const BATCH = 200
const queueKey = (tenantId: string, userId: string) => `heavyops:api:${tenantId}:${userId}:queue`

/** Sends record changes in order, keeps them on the device until the server has them, and reports what it refused. */
export class RemoteWorkspace implements RemoteStore {
  initial: AppState
  private gateway: Gateway
  private seen: AppState
  private queue: RecordChange[]
  private key: string
  private timer = 0
  private version = 0
  private send: ((action: StoreAction) => void) | null = null
  private busy = false
  /** Server records handed to the store that have not shown up in its state yet. */
  private arriving = new Map<string, RemoteRow>()
  /** Rows at the head of the queue that are on the wire. A newer edit must not overwrite them, or it would be dropped as sent. */
  private inflight = 0
  private wait = 600

  private constructor(gateway: Gateway, user: SessionUser, state: AppState, queue: RecordChange[]) {
    this.gateway = gateway
    this.initial = state
    this.seen = state
    this.queue = queue
    this.key = queueKey(user.tenantId, user.id)
    window.addEventListener('online', () => this.schedule(0))
    if (queue.length) this.schedule(0)
  }

  static async open(gateway: Gateway, user: SessionUser): Promise<RemoteWorkspace> {
    const key = queueKey(user.tenantId, user.id)
    const queue = JSON.parse(localStorage.getItem(key) ?? '[]') as RecordChange[]
    // Work done offline goes up first, so the workspace that comes back already includes it.
    while (queue.length) {
      await gateway.changes(queue.slice(0, BATCH))
      queue.splice(0, BATCH)
      localStorage.setItem(key, JSON.stringify(queue))
    }
    const none = () => null
    const [workspace, harnesses, briefings, shifts] = await Promise.all([gateway.workspace(), gateway.harnesses().catch(none), gateway.briefings().catch(none), gateway.myShifts().catch(none)])
    const state = stateFromRecords(workspace.records, user)
    const version = workspace.version
    const usage = roleCan(state, user.role, 'see.margin') || roleCan(state, user.role, 'do.admin') ? await gateway.usage().catch(none) : null
    if (harnesses) state.harness = { ...state.harness, ...(Object.fromEntries(harnesses.harnesses.map((row) => [row.id, row])) as Partial<Record<HarnessId, HarnessConfig>>) }
    if (briefings) state.briefings = briefings.briefings
    if (shifts) state.shifts = [...shifts.recent.filter((row) => row.id !== shifts.current?.id), ...(shifts.current ? [shifts.current] : [])]
    if (usage) {
      state.spendCaps = usage.caps
      const at = new Date().toISOString()
      const row = (id: string, partial: Partial<UsageEvent>): UsageEvent => ({ id, at, harnessId: '', role: '', kind: 'llm', provider: '', model: '', inputTokens: 0, cachedTokens: 0, outputTokens: 0, audioSeconds: 0, storageBytes: 0, messages: 0, costUsd: 0, simulated: false, ...partial })
      // The month so far, minus today, is dated to the first so the daily meter reads correctly.
      const first = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()
      const older = usage.totalUsd > 0 ? 1 - usage.todayUsd / usage.totalUsd : 0
      state.usage = usage.byKind.flatMap((item, i) => [
        row(`srv-${i}`, { at: first, kind: item.kind, provider: item.provider, model: item.model, messages: item.calls, costUsd: item.costUsd * older }),
        row(`srv-${i}-today`, { kind: item.kind, provider: item.provider, model: item.model, messages: 0, costUsd: item.costUsd * (1 - older) }),
      ])
    }
    const remote = new RemoteWorkspace(gateway, user, state, queue)
    remote.version = version
    return remote
  }

  /** Starts live updates. Other people's changes arrive every 20 seconds, and right after our own are saved. */
  attach = (send: (action: StoreAction) => void): (() => void) => {
    this.send = send
    const tick = () => {
      if (document.visibilityState === 'visible') void this.pull()
    }
    const id = window.setInterval(tick, 20_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      this.send = null
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', tick)
    }
  }

  private async pull(): Promise<void> {
    if (this.busy || this.queue.length || !this.send || !navigator.onLine) return
    try {
      const { version, full, records } = await this.gateway.workspace(this.version)
      // Edits made while this was in flight win. The next pull brings the server's answer to them.
      const waiting = new Set(this.queue.map((row) => `${row.collection}/${row.id}`))
      if (waiting.size) return
      const rows = toRows(records)
      if (full) {
        const kept = new Set(records.map((row) => `${row.collection}/${row.id}`))
        for (const { collection, id } of diffStates(this.seen, { ...this.seen, ...Object.fromEntries(TOP.map((key) => [key, []])) })) if (!kept.has(`${collection}/${id}`)) rows.push({ collection, id, value: null })
      }
      this.version = version
      if (!rows.length) return
      for (const row of rows) this.arriving.set(`${row.collection}/${row.id}`, row)
      this.send({ type: 'mergeRemote', rows })
    } catch {
      // Offline or signed out. The next tick tries again.
    }
  }

  onState = (state: AppState): void => {
    const changes = diffStates(this.seen, state).filter((change) => {
      const key = `${change.collection}/${change.id}`
      if (!isArrival(change, this.arriving.get(key))) return true
      this.arriving.delete(key)
      return false
    })
    this.seen = state
    if (!changes.length) return
    for (const change of changes) {
      const at = this.queue.findIndex((row, i) => i >= this.inflight && row.collection === change.collection && row.id === change.id)
      if (at >= 0) this.queue[at] = change
      else this.queue.push(change)
    }
    this.save()
    this.schedule(600)
  }

  onAction = (action: StoreAction): void => {
    const fail = (error: unknown) => toast(error instanceof Error ? error.message : 'The server refused that change.', 'bad')
    if (action.type === 'saveHarness') this.gateway.saveHarness(action.config, action.note).catch(fail)
    if (action.type === 'setSpendCaps') this.gateway.saveCaps(action.caps).catch(fail)
  }

  private save(): void {
    try {
      localStorage.setItem(this.key, JSON.stringify(this.queue))
    } catch {
      toast('This device is out of storage. Stay online until your changes are sent.', 'bad')
    }
  }

  private schedule(delay: number): void {
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => void this.flush(), delay)
  }

  private async flush(): Promise<void> {
    if (this.busy || !this.queue.length || !navigator.onLine) return
    this.busy = true
    const batch = this.queue.slice(0, BATCH)
    this.inflight = batch.length
    try {
      const result = await this.gateway.changes(batch)
      this.queue.splice(0, batch.length)
      this.wait = 600
      for (const row of result.rejected) {
        const sent = batch.find((item) => item.collection === row.collection && item.id === row.id)
        // The server decides about location. A refused position is dropped so the note itself still gets through.
        if (sent?.value && (row.code === 'not_clocked_in' || row.code === 'location_policy')) this.queue.push({ ...sent, value: { ...(sent.value as object), geo: null } })
        else toast(`Not saved: ${row.message}`, 'bad')
      }
    } catch {
      this.wait = Math.min(60_000, this.wait * 2)
    }
    this.busy = false
    this.inflight = 0
    this.save()
    if (this.queue.length) this.schedule(this.wait)
    else void this.pull()
  }
}
