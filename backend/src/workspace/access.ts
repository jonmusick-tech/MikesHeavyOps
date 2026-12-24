import type { Capability } from '../shared/typesOps'
import type { Collection, RecordValue } from './schemas'
import type { Scope } from './scope'

export interface Meta {
  createdBy: string
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const lines = (value: RecordValue): RecordValue[] => list(value.lines) as RecordValue[]

/** Whether the record belongs to the caller: their own card, note, flag, or shift sheet. */
export function isOwn(collection: Collection, value: RecordValue, meta: Meta, scope: Scope): boolean {
  if (meta.createdBy === scope.id) return true
  if (!scope.employeeId) return false
  if (collection === 'voiceLog') return value.authorId === scope.employeeId
  if (collection === 'flags') return value.reporterId === scope.employeeId
  if (collection === 'notices') return value.employeeId === scope.employeeId
  if (collection === 'timecards') return lines(value).some((row) => row.employeeId === scope.employeeId)
  return false
}

/** A timecard made only of the caller's own hours. This is the only kind a Day Worker may write. */
export const isOwnTimecard = (value: RecordValue, scope: Scope): boolean =>
  scope.employeeId !== '' && lines(value).length > 0 && lines(value).every((row) => row.employeeId === scope.employeeId)

type Rule = (value: RecordValue, scope: Scope, meta: Meta) => boolean

const own = (collection: Collection, ...caps: Capability[]): Rule => (value, scope, meta) => scope.any(...caps) || isOwn(collection, value, meta, scope)
const needs = (...caps: Capability[]): Rule => (_value, scope) => scope.any(...caps)

const RATES: Capability[] = ['page.ratebook', 'page.estimating', 'do.jobs', 'page.field', 'page.optimizers']

const READ: Record<Exclude<Collection, 'settings'>, Rule> = {
  // Without the project brief, a crew still sees the job it is standing on, with the brief fields masked.
  jobs: (value, scope) => scope.any('view.brief', 'page.jobcost', 'page.portfolio', 'do.jobs') || scope.jobIds.has(text(value.id)),
  // An estimate is margin from top to bottom, so it is hidden whole instead of field by field.
  estimates: (_value, scope) => scope.can('see.margin') && scope.any('page.estimating', 'page.jobcost', 'do.jobs'),
  // Own crew always. Other crews through tomorrow need view.crews, and anything later needs view.lookahead.
  tasks: (value, scope) => scope.crewIds.has(text(value.crewId)) || scope.any('do.schedule', 'page.month') || scope.can(text(value.date) <= scope.tomorrow ? 'view.crews' : 'view.lookahead'),
  gates: (value, scope) => scope.any('view.lookahead', 'do.schedule', 'page.risk') || list(value.taskIds).some((id) => scope.taskIds.has(text(id))),
  crews: (value, scope) => scope.can('view.crews') || scope.crewIds.has(text(value.id)),
  timecards: own('timecards', 'page.field', 'page.jobcost', 'page.production'),
  fieldNotes: own('fieldNotes', 'page.field', 'page.jobcost'),
  tmTickets: needs('page.field', 'page.changes', 'page.jobcost'),
  changeOrders: needs('page.changes', 'page.portfolio', 'page.jobcost', 'do.approveCO'),
  dispatch: (value, scope) => scope.any('page.dispatch', 'do.dispatch', 'view.crews') || value.resourceId === scope.employeeId || scope.crewIds.has(text(value.resourceId)),
  equipment: () => true,
  workOrders: needs('page.fleet', 'do.fleet', 'do.safety'),
  safety: own('safety', 'page.safety', 'do.safety', 'view.safetyTrends'),
  haulTickets: needs('page.fleet', 'page.jobcost', 'do.fleet'),
  voiceLog: own('voiceLog', 'page.voicelog'),
  flags: (value, scope, meta) => scope.any('do.triage', 'view.safetyTrends') || isOwn('flags', value, meta, scope) || scope.taskIds.has(text(value.taskId)) || value.ownerRole === scope.role,
  attachments: (value, scope, meta) => {
    if (scope.any('page.voicelog', 'do.triage', 'page.field', 'page.jobcost') || isOwn('attachments', value, meta, scope)) return true
    const links = (value.links ?? {}) as RecordValue
    return scope.taskIds.has(text(links.taskId)) || (Boolean(links.flagId) && scope.can('view.safetyTrends'))
  },
  savings: needs('page.optimizers', 'page.risk', 'see.margin'),
  notices: own('notices', 'do.schedule', 'do.dispatch'),
  employees: (value, scope) => scope.any('view.crews', 'page.ratebook') || value.id === scope.employeeId || scope.crewMembers.has(text(value.id)),
  laborClasses: () => true,
  equipmentClasses: needs(...RATES),
  materials: needs(...RATES),
  subcontractors: needs(...RATES),
  meterReadings: needs('page.fleet', 'do.fleet'),
  fuelEntries: needs('page.fleet', 'do.fleet'),
  users: () => true,
}

const SETTINGS_READ: Record<string, (scope: Scope) => boolean> = {
  company: () => true,
  rbac: () => true,
  enabledModules: () => true,
  // Everybody may know how their own location is handled.
  locationPolicy: () => true,
  optimizer: (scope) => scope.can('page.optimizers'),
  spendCaps: (scope) => scope.any('do.admin', 'see.margin'),
  economics: (scope) => scope.can('see.margin'),
}

export function canRead(collection: Collection, id: string, value: RecordValue, meta: Meta, scope: Scope): boolean {
  if (collection === 'settings') return SETTINGS_READ[id]?.(scope) ?? false
  return READ[collection](value, scope, meta)
}

/** False when nothing in the collection could ever be visible, so a sync does not even mention that a record exists. */
export function canReadAny(collection: Collection, scope: Scope): boolean {
  if (collection === 'estimates') return scope.can('see.margin')
  const closed: Partial<Record<Collection, Capability[]>> = {
    tmTickets: ['page.field', 'page.changes', 'page.jobcost'],
    changeOrders: ['page.changes', 'page.portfolio', 'page.jobcost', 'do.approveCO'],
    workOrders: ['page.fleet', 'do.fleet', 'do.safety'],
    haulTickets: ['page.fleet', 'page.jobcost', 'do.fleet'],
    savings: ['page.optimizers', 'page.risk', 'see.margin'],
    equipmentClasses: RATES,
    materials: RATES,
    subcontractors: RATES,
    meterReadings: ['page.fleet', 'do.fleet'],
    fuelEntries: ['page.fleet', 'do.fleet'],
  }
  const caps = closed[collection]
  return !caps || scope.any(...caps)
}

/** Fields hidden from the caller for privacy, not money. These blank out to a value the browser type allows. */
export function redactPersonal(collection: Collection, value: RecordValue, scope: Scope): RecordValue {
  if (collection === 'employees' && value.id !== scope.employeeId && !scope.any('do.dispatch', 'do.onboard', 'page.ratebook')) {
    const { phone: _phone, certs: _certs, weekHours: _hours, daysStraight: _days, ...rest } = value
    return rest
  }
  // A crew card can carry other people's hours. A worker sees only the lines that are theirs.
  if (collection === 'timecards' && !scope.any('page.field', 'page.jobcost', 'page.production')) {
    return { ...value, lines: lines(value).filter((row) => row.employeeId === scope.employeeId) }
  }
  return value
}

export const WRITE_CAPS: Record<Exclude<Collection, 'settings'>, { upsert: Capability[]; remove: Capability[] }> = {
  jobs: { upsert: ['do.jobs'], remove: ['do.jobs'] },
  estimates: { upsert: ['do.jobs'], remove: ['do.jobs'] },
  tasks: { upsert: ['do.schedule'], remove: ['do.schedule'] },
  gates: { upsert: ['do.schedule'], remove: ['do.schedule'] },
  // Crew membership decides what a person may see, so scheduling alone is not enough.
  crews: { upsert: ['do.onboard'], remove: ['do.onboard'] },
  timecards: { upsert: ['page.field'], remove: ['page.field'] },
  fieldNotes: { upsert: ['page.field'], remove: ['page.field'] },
  tmTickets: { upsert: ['page.field'], remove: ['page.field'] },
  changeOrders: { upsert: ['do.approveCO'], remove: ['do.approveCO'] },
  dispatch: { upsert: ['do.dispatch'], remove: ['do.dispatch'] },
  equipment: { upsert: ['do.onboard', 'do.fleet'], remove: ['do.onboard'] },
  workOrders: { upsert: ['do.fleet', 'do.safety'], remove: ['do.fleet'] },
  safety: { upsert: ['do.safety'], remove: ['do.safety'] },
  haulTickets: { upsert: ['do.fleet'], remove: ['do.fleet'] },
  voiceLog: { upsert: ['page.voicelog'], remove: [] },
  flags: { upsert: ['do.triage'], remove: [] },
  attachments: { upsert: ['do.triage'], remove: [] },
  savings: { upsert: ['page.optimizers', 'page.risk'], remove: ['page.optimizers', 'page.risk'] },
  notices: { upsert: ['do.schedule', 'do.dispatch'], remove: ['do.schedule', 'do.dispatch'] },
  employees: { upsert: ['page.ratebook', 'do.onboard'], remove: ['page.ratebook'] },
  laborClasses: { upsert: ['page.ratebook'], remove: ['page.ratebook'] },
  equipmentClasses: { upsert: ['page.ratebook'], remove: ['page.ratebook'] },
  materials: { upsert: ['page.ratebook'], remove: ['page.ratebook'] },
  subcontractors: { upsert: ['page.ratebook'], remove: ['page.ratebook'] },
  meterReadings: { upsert: ['do.fleet'], remove: ['do.fleet'] },
  fuelEntries: { upsert: ['do.fleet'], remove: ['do.fleet'] },
  users: { upsert: ['do.admin'], remove: ['do.admin'] },
}

export const SETTINGS_WRITE: Record<string, Capability[]> = {
  company: ['do.admin'],
  rbac: ['do.admin'],
  enabledModules: ['do.admin'],
  locationPolicy: ['do.admin'],
  spendCaps: ['do.admin'],
  economics: ['do.admin'],
  optimizer: ['page.optimizers'],
}
