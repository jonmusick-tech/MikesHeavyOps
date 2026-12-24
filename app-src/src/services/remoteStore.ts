import { createBlankState } from '../data/seed'
import { normalizeState } from '../lib/migrate'
import { toast } from '../lib/toast'
import type { StoreAction } from '../store/actions'
import type { RemoteStore } from '../store/AppStore'
import type { AppState } from '../types'
import type { HarnessConfig, HarnessId, UsageEvent } from '../typesOps'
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
  savings: ['amount'],
  gates: ['exposure'],
  timecards: ['laborRate', 'burdenPct', 'equipRate'],
}
const HIDDEN_ROWS: Partial<Record<string, Record<string, string[]>>> = {
  jobs: { costCodes: ['budgetCost', 'laborBudget', 'burdenBudget', 'equipOwnBudget', 'equipOpBudget', 'permMatBudget', 'constMatBudget', 'subBudget', 'truckBudget'] },
  timecards: { lines: ['laborRate', 'burdenPct', 'equipRate'] },
  tmTickets: { labor: ['rate'], equipment: ['rate'], materials: ['unitCost'] },
}

type Row = Record<string, unknown> & { id: string }

function fill(row: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  const next = { ...row }
  for (const key of keys) if (typeof next[key] !== 'number') next[key] = 0
  return next
}

function unmask(collection: string, value: Row): Row {
  const next = fill(value, HIDDEN[collection] ?? [])
  for (const [key, columns] of Object.entries(HIDDEN_ROWS[collection] ?? {})) {
    next[key] = Array.isArray(next[key]) ? (next[key] as Record<string, unknown>[]).map((row) => fill(row, columns)) : []
  }
  return next as Row
}

export function stateFromRecords(records: WorkspaceRecord[], user: SessionUser): AppState {
  const blank = createBlankState()
  const groups = new Map<string, Row[]>()
  const settings: Record<string, unknown> = {}
  for (const row of records) {
    if (row.deleted) continue
    if (row.collection === 'settings') settings[row.id] = row.value
    else groups.set(row.collection, [...(groups.get(row.collection) ?? []), unmask(row.collection, { ...(row.value as Row), id: row.id })])
  }
  const raw = {
    ...blank,
    ...Object.fromEntries(TOP.map((key) => [key, groups.get(key) ?? []])),
    ...settings,
    rateBook: Object.fromEntries(RATES.map((key) => [key, groups.get(key) ?? []])),
    previewRole: user.role,
    actingEmployeeId: user.employeeId,
    demoAnchor: '',
    activeJobId: undefined,
    activeEstimateId: undefined,
    selectedBidItemId: undefined,
    selectedActivityId: undefined,
  }
  return normalizeState(raw)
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
  private busy = false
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
    const [workspace, harnesses, usage, briefings, shifts] = await Promise.all([gateway.workspace(), gateway.harnesses().catch(none), gateway.usage().catch(none), gateway.briefings().catch(none), gateway.myShifts().catch(none)])
    const state = stateFromRecords(workspace.records, user)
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
    return new RemoteWorkspace(gateway, user, state, queue)
  }

  onState = (state: AppState): void => {
    const changes = diffStates(this.seen, state)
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
    if (action.type === 'decideVoice') this.gateway.approve(action.recordId, action.decision.fieldId, action.decision.status, action.decision.values).catch(fail)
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
      for (const row of result.rejected.slice(0, 2)) toast(`Not saved: ${row.message}`, 'bad')
    } catch {
      this.wait = Math.min(60_000, this.wait * 2)
    }
    this.busy = false
    this.inflight = 0
    this.save()
    if (this.queue.length) this.schedule(this.wait)
  }
}
