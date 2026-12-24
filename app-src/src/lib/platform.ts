import { createCopperState } from '../data/seedCopper'
import { createSeedState } from '../data/seed'
import type { AppState } from '../types'
import { DEFAULT_ACCENT } from '../data/defaults'
import { addWorkdays, diffDays, uid, workdayToday, workdaysBetween } from './format'
import { normalizeState } from './migrate'

/** Storage layout. One index key, then every tenant under its own prefix so no read can cross tenants by accident. */
const INDEX_KEY = 'heavyops:platform'
const LEGACY_KEYS = ['heavyops-v2', 'heavyops-demo-v1']
const PLATFORM_VERSION = 1
export const MAX_SNAPSHOTS = 5

const stateKey = (id: string) => `heavyops:tenant:${id}:state`
const snapshotKey = (id: string) => `heavyops:tenant:${id}:snapshots`

export interface TenantMeta {
  id: string
  name: string
  city: string
  accent: string
  initials: string
  kind: 'demo' | 'client'
  createdAt: string
}

export interface PlatformIndex {
  version: number
  activeTenantId: string
  tenants: TenantMeta[]
}

export interface Snapshot {
  id: string
  label: string
  at: string
  bytes: number
  state: AppState
}

const DEMO_TENANTS: Record<string, { meta: TenantMeta; create: () => AppState }> = {
  sonoran: {
    meta: { id: 'sonoran', name: 'Sonoran Civil Constructors', city: 'Tucson, AZ', accent: DEFAULT_ACCENT, initials: 'SC', kind: 'demo', createdAt: '2026-04-06T15:00:00.000Z' },
    create: createSeedState,
  },
  copperstate: {
    meta: { id: 'copperstate', name: 'Copper State Utility & Earthwork', city: 'Casa Grande, AZ', accent: '#35b5a6', initials: 'CU', kind: 'demo', createdAt: '2026-09-21T15:00:00.000Z' },
    create: createCopperState,
  },
}

function read<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(key)
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

export function savePlatform(index: PlatformIndex): boolean {
  return write(INDEX_KEY, index)
}

export function loadPlatform(): PlatformIndex {
  const stored = read<PlatformIndex>(INDEX_KEY)
  if (stored && Array.isArray(stored.tenants) && stored.tenants.length) {
    const active = stored.tenants.some((row) => row.id === stored.activeTenantId) ? stored.activeTenantId : stored.tenants[0].id
    return { version: PLATFORM_VERSION, activeTenantId: active, tenants: stored.tenants }
  }
  // First v2 visit. A v1 workspace moves into the first tenant, and its old key is left alone as a fallback.
  const index: PlatformIndex = { version: PLATFORM_VERSION, activeTenantId: 'sonoran', tenants: Object.values(DEMO_TENANTS).map((row) => row.meta) }
  for (const key of LEGACY_KEYS) {
    const legacy = read<unknown>(key)
    if (!legacy) continue
    const state = normalizeState(legacy)
    write(stateKey('sonoran'), state)
    index.tenants[0] = { ...index.tenants[0], name: state.company.name, city: state.company.city, accent: state.company.accent, initials: state.company.initials }
    break
  }
  savePlatform(index)
  return index
}

/** Keep the sample schedule centered on today by shifting every date the same number of workdays. */
export function rollDemoDates(state: AppState, today = workdayToday()): AppState {
  if (!state.demoAnchor || state.demoAnchor === today) return state
  const shift = workdaysBetween(state.demoAnchor, today)
  if (shift <= 0) return state
  const move = (iso: string) => addWorkdays(iso, shift)
  const later = (iso: string) => new Date(Date.parse(iso) + diffDays(state.demoAnchor, today) * 86_400_000).toISOString()
  const seededFlag = /^(fg-\d|cg-f\d)$/
  const seededUsage = /^us-[lrsmc]\d+$/
  return {
    ...state,
    demoAnchor: today,
    tasks: state.tasks.map((row) => ({ ...row, date: move(row.date) })),
    gates: state.gates.map((row) => ({ ...row, needBy: move(row.needBy), expires: row.expires ? move(row.expires) : undefined })),
    haulTickets: state.haulTickets.map((row) => ({ ...row, date: move(row.date) })),
    flags: state.flags.map((row) => (seededFlag.test(row.id) ? { ...row, at: later(row.at), dueAt: later(row.dueAt), history: row.history.map((step) => ({ ...step, at: later(step.at) })) } : row)),
    usage: state.usage.map((row) => (seededUsage.test(row.id) ? { ...row, at: later(row.at) } : row)),
    dispatch: state.dispatch.map((row) => {
      const date = move(row.date)
      return { ...row, date, day: new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }) }
    }),
    optimizer: { ...state.optimizer, pour: { ...state.optimizer.pour, date: move(state.optimizer.pour.date) } },
    rateBook: {
      ...state.rateBook,
      employees: state.rateBook.employees.map((row) => (row.certs ? { ...row, certs: row.certs.map((item) => ({ ...item, expires: move(item.expires) })) } : row)),
    },
    jsaSigned: {},
  }
}

export function seedTenant(id: string): AppState {
  return (DEMO_TENANTS[id]?.create ?? createSeedState)()
}

export function loadTenant(id: string): AppState {
  const stored = read<unknown>(stateKey(id))
  if (!stored) return seedTenant(id)
  return rollDemoDates(normalizeState(stored))
}

export function saveTenant(id: string, state: AppState): boolean {
  return write(stateKey(id), state)
}

export function removeTenant(id: string): void {
  localStorage.removeItem(stateKey(id))
  localStorage.removeItem(snapshotKey(id))
}

export function newTenantMeta(state: AppState): TenantMeta {
  return { id: uid('tn'), name: state.company.name, city: state.company.city, accent: state.company.accent, initials: state.company.initials, kind: 'client', createdAt: new Date().toISOString() }
}

export function listSnapshots(id: string): Snapshot[] {
  return read<Snapshot[]>(snapshotKey(id)) ?? []
}

export function takeSnapshot(id: string, label: string, state: AppState): Snapshot[] | null {
  const snapshot: Snapshot = { id: uid('sn'), label, at: new Date().toISOString(), bytes: JSON.stringify(state).length, state }
  const next = [snapshot, ...listSnapshots(id)].slice(0, MAX_SNAPSHOTS)
  return write(snapshotKey(id), next) ? next : null
}

export function dropSnapshot(id: string, snapshotId: string): Snapshot[] {
  const next = listSnapshots(id).filter((row) => row.id !== snapshotId)
  write(snapshotKey(id), next)
  return next
}

export function tenantBytes(id: string): number {
  return (localStorage.getItem(stateKey(id)) ?? '').length
}
