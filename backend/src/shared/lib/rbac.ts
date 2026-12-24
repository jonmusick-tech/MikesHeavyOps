// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { StoreAction } from '../store/actions'
import { USER_ROLES, type AppState, type RouteId, type UserRole } from '../types'
import type { Capability } from '../typesOps'

export const CAPABILITY_GROUPS: { label: string; rows: { id: Capability; label: string }[] }[] = [
  {
    label: 'Screens',
    rows: [
      { id: 'page.myday', label: 'My Day' },
      { id: 'page.week', label: 'My Week board' },
      { id: 'page.huddle', label: 'Daily Huddle' },
      { id: 'page.month', label: '30-day lookahead' },
      { id: 'page.portfolio', label: 'Portfolio & margin' },
      { id: 'page.optimizers', label: 'Profit Guard optimizers' },
      { id: 'page.risk', label: 'Risk radar' },
      { id: 'page.voicelog', label: 'Voice evidence log (all crew)' },
      { id: 'page.copilot', label: 'AI Copilot' },
      { id: 'page.estimating', label: 'Estimating' },
      { id: 'page.jobcost', label: 'Job costing' },
      { id: 'page.field', label: 'Timecards & diary' },
      { id: 'page.production', label: 'Production history' },
      { id: 'page.changes', label: 'Change orders' },
      { id: 'page.dispatch', label: 'Resource planner' },
      { id: 'page.fleet', label: 'Fleet & GPS' },
      { id: 'page.safety', label: 'Safety' },
      { id: 'page.ratebook', label: 'Rate book' },
    ],
  },
  {
    label: 'See above my level',
    rows: [
      { id: 'view.brief', label: 'Project brief and goals' },
      { id: 'view.progress', label: 'Overall job progress' },
      { id: 'view.lookahead', label: 'Two-week lookahead' },
      { id: 'view.safetyTrends', label: 'Safety and quality trends' },
      { id: 'view.crews', label: 'What other crews are doing' },
    ],
  },
  {
    label: 'Sensitive numbers',
    rows: [
      { id: 'see.cost', label: 'Job cost and burn $' },
      { id: 'see.pay', label: 'Pay rates' },
      { id: 'see.margin', label: 'Contract value and margin' },
    ],
  },
  {
    label: 'Actions',
    rows: [
      { id: 'do.flag', label: 'Raise a quality or safety flag' },
      { id: 'do.triage', label: 'Work and close other people’s flags' },
      { id: 'do.ownWork', label: 'Run own tasks, time, and notes' },
      { id: 'do.schedule', label: 'Delay, move, or re-sequence tasks' },
      { id: 'do.dispatch', label: 'Dispatch crews and equipment' },
      { id: 'do.fleet', label: 'Tag equipment up or down' },
      { id: 'do.safety', label: 'Manage safety records' },
      { id: 'do.onboard', label: 'Add employees and equipment' },
      { id: 'do.jobs', label: 'Create and edit jobs and estimates' },
      { id: 'do.approveCO', label: 'Draft and approve change orders' },
      { id: 'do.admin', label: 'Platform administration' },
    ],
  },
]

export const ALL_CAPABILITIES: Capability[] = CAPABILITY_GROUPS.flatMap((group) => group.rows.map((row) => row.id))

const WORKER: Capability[] = ['page.myday', 'do.ownWork', 'do.flag', 'view.brief', 'view.progress', 'view.safetyTrends']
const SITE_BOSS: Capability[] = [
  ...WORKER,
  'view.lookahead',
  'view.crews',
  'do.triage',
  'page.week',
  'page.huddle',
  'page.voicelog',
  'page.field',
  'page.dispatch',
  'page.fleet',
  'page.safety',
  'do.schedule',
  'do.dispatch',
  'do.fleet',
  'do.safety',
]
const SUPER: Capability[] = [
  ...SITE_BOSS,
  'page.month',
  'page.optimizers',
  'page.risk',
  'page.copilot',
  'page.jobcost',
  'page.production',
  'page.changes',
  'see.cost',
  'do.onboard',
  'do.approveCO',
]

export function defaultRbac(): Record<UserRole, Capability[]> {
  return {
    'Day Worker': [...WORKER],
    'Site Boss': [...SITE_BOSS],
    Superintendent: [...SUPER],
    'Project Manager': ALL_CAPABILITIES.filter((cap) => cap !== 'do.admin'),
    Admin: [...ALL_CAPABILITIES],
  }
}

export function normalizeRbac(raw: unknown): Record<UserRole, Capability[]> {
  const base = defaultRbac()
  if (!raw || typeof raw !== 'object') return base
  const data = raw as Partial<Record<UserRole, unknown>>
  for (const role of USER_ROLES) {
    const list = data[role]
    if (role !== 'Admin' && Array.isArray(list)) {
      base[role] = ALL_CAPABILITIES.filter((cap) => list.includes(cap))
    }
  }
  return base
}

const LEGACY_ROLES: Record<string, UserRole> = {
  'Owner / Admin': 'Admin',
  'Chief Estimator': 'Project Manager',
  'Fleet Manager': 'Superintendent',
  'Safety Officer': 'Superintendent',
}

export function asRole(value: unknown, fallback: UserRole = 'Superintendent'): UserRole {
  if (USER_ROLES.includes(value as UserRole)) return value as UserRole
  return LEGACY_ROLES[String(value)] ?? fallback
}

export function roleCan(state: Pick<AppState, 'rbac'>, role: UserRole, cap: Capability): boolean {
  // Reporting a hazard is never something an administrator can switch off.
  if (role === 'Admin' || cap === 'do.flag') return true
  return state.rbac[role]?.includes(cap) ?? false
}

export const ROLE_HOME: Record<UserRole, RouteId> = {
  'Day Worker': 'my-day',
  'Site Boss': 'huddle',
  Superintendent: 'my-month',
  'Project Manager': 'portfolio',
  Admin: 'platform',
}

const FIELD: Capability[] = ['page.field', 'do.ownWork']
const SCHEDULE: Capability[] = ['do.schedule']
const DISPATCH: Capability[] = ['do.dispatch']
const FLEET: Capability[] = ['do.fleet']
const SAFETY: Capability[] = ['do.safety', 'do.ownWork']
const JOBS: Capability[] = ['do.jobs']
const CHANGES: Capability[] = ['do.approveCO']
const RATES: Capability[] = ['page.ratebook']
const ADMIN: Capability[] = ['do.admin']

/** Capabilities that unlock each write. A listed action needs at least one. Unlisted actions are personal view state. */
export const ACTION_CAPS: Partial<Record<StoreAction['type'], Capability[]>> = {
  reset: ADMIN,
  blank: ADMIN,
  hydrate: ADMIN,
  updateCompany: ADMIN,
  saveUser: ADMIN,
  deleteUser: ADMIN,
  setModuleEnabled: ADMIN,
  updateAi: ADMIN,
  setRbac: ADMIN,
  resetRbac: ADMIN,
  createEstimate: JOBS,
  updateEstimate: JOBS,
  duplicateEstimate: JOBS,
  deleteEstimate: JOBS,
  updateBidItem: JOBS,
  addBidItem: JOBS,
  deleteBidItem: JOBS,
  addActivity: JOBS,
  updateActivity: JOBS,
  deleteActivity: JOBS,
  setProdRate: JOBS,
  setCrewHours: JOBS,
  updateResource: JOBS,
  addResource: JOBS,
  removeResource: JOBS,
  convertWonBid: JOBS,
  createJob: JOBS,
  updateJob: JOBS,
  deleteJob: JOBS,
  addCostCode: JOBS,
  updateCostCode: JOBS,
  deleteCostCode: JOBS,
  saveTimecard: FIELD,
  deleteTimecard: ['page.field'],
  saveFieldNote: FIELD,
  deleteFieldNote: ['page.field'],
  saveTmTicket: ['page.field'],
  deleteTmTicket: ['page.field'],
  addChangeOrder: CHANGES,
  updateChangeOrder: CHANGES,
  deleteChangeOrder: CHANGES,
  setChangeStatus: CHANGES,
  saveDispatch: DISPATCH,
  deleteDispatch: DISPATCH,
  moveDispatch: DISPATCH,
  copyDispatchDay: DISPATCH,
  saveEquipment: ['do.onboard', 'do.fleet'],
  updateEquipment: FLEET,
  retireEquipment: FLEET,
  deleteEquipment: ['do.onboard'],
  addMeterReading: FLEET,
  addFuelEntry: FLEET,
  saveWorkOrder: FLEET,
  setWorkOrderStatus: FLEET,
  deleteWorkOrder: FLEET,
  saveSafety: SAFETY,
  deleteSafety: ['do.safety'],
  closeSafety: ['do.safety'],
  inspectionToWorkOrder: ['do.safety'],
  saveLaborClass: RATES,
  deleteLaborClass: RATES,
  saveEmployee: ['page.ratebook', 'do.onboard'],
  deleteEmployee: RATES,
  saveEquipmentClass: RATES,
  deleteEquipmentClass: RATES,
  saveMaterial: RATES,
  deleteMaterial: RATES,
  saveSubcontractor: RATES,
  deleteSubcontractor: RATES,
  saveTask: SCHEDULE,
  patchTask: SCHEDULE,
  deleteTask: SCHEDULE,
  setTaskStatus: ['do.ownWork'],
  addGate: SCHEDULE,
  patchGate: SCHEDULE,
  patchTicket: FLEET,
  addNotices: SCHEDULE,
  raiseFlag: ['do.flag'],
  moveFlag: ['do.triage'],
  linkFlag: ['do.triage'],
  saveHarness: ADMIN,
  setSpendCaps: ADMIN,
  setLocationPolicy: ADMIN,
  clockIn: ['do.ownWork'],
  clockOut: ['do.ownWork'],
  breadcrumb: ['do.ownWork'],
  setEconomics: ADMIN,
  bankSavings: ['page.optimizers', 'page.risk'],
  removeSavings: ['page.optimizers', 'page.risk'],
}
