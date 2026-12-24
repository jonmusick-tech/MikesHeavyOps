import type { Sql } from '../db/types'
import { defaultCaps, defaultEconomics } from '../shared/lib/economics'
import { defaultLocationPolicy } from '../shared/lib/location'
import { defaultRbac } from '../shared/lib/rbac'
import type { AppState } from '../shared/types'
import type { Collection, RecordValue } from './schemas'

/** Fills the browser's AppState shape from stored records, so the shared modules run on the server unchanged. Unmasked: server use only. */
export async function loadState(sql: Sql, collections?: Collection[]): Promise<AppState> {
  const { rows } = await sql.query<{ collection: Collection; id: string; value: RecordValue }>(
    `SELECT collection, id, value FROM workspace_records WHERE NOT deleted AND ($1::text[] IS NULL OR collection = ANY($1::text[])) ORDER BY collection, id`,
    [collections ?? null],
  )
  return toState(rows)
}

export function toState(rows: { collection: Collection; id: string; value: RecordValue }[]): AppState {
  const of = (name: Collection) => rows.filter((row) => row.collection === name).map((row) => row.value)
  const setting = (id: string) => rows.find((row) => row.collection === 'settings' && row.id === id)?.value
  const state = {
    rateBook: { laborClasses: of('laborClasses'), employees: of('employees'), equipmentClasses: of('equipmentClasses'), materials: of('materials'), subcontractors: of('subcontractors') },
    company: setting('company'),
    rbac: setting('rbac') ?? defaultRbac(),
    optimizer: setting('optimizer'),
    spendCaps: setting('spendCaps') ?? defaultCaps(),
    economics: setting('economics') ?? defaultEconomics(1),
    locationPolicy: setting('locationPolicy') ?? defaultLocationPolicy(),
    enabledModules: setting('enabledModules') ?? {},
    usage: [], audit: [], syncedSeq: 0, briefings: [], harnessHistory: [], shifts: [], jsaSigned: {}, actingEmployeeId: '', workerLang: 'en', demoAnchor: '',
  }
  const lists = ['jobs', 'estimates', 'tasks', 'gates', 'crews', 'timecards', 'fieldNotes', 'tmTickets', 'changeOrders', 'dispatch', 'equipment', 'workOrders', 'safety', 'haulTickets', 'voiceLog', 'flags', 'attachments', 'savings', 'notices', 'meterReadings', 'fuelEntries', 'users'] as const
  // Every record passed its schema on the way in, so this is the one place the generic JSON is given its domain type.
  return { ...state, ...Object.fromEntries(lists.map((name) => [name, of(name)])) } as unknown as AppState
}
