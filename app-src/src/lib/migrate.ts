import { createBlankState, createSeedState } from '../data/seed'
import { defaultAiSettings, defaultCompany, defaultUsers } from '../data/defaults'
import { defaultEnabledModules } from '../modules/registry'
import { createSeedRateBook } from '../data/rateBook'
import { addDays, startOfWeek, uid, weekdayLabel } from './format'
import type {
  Activity,
  AppState,
  DispatchAssignment,
  Equipment,
  Estimate,
  EstimateStatus,
  SafetyRecord,
  TimeCard,
  TimeCardLine,
  WorkOrder,
} from '../types'
import { SCHEMA_VERSION, USER_ROLES, type AiSettings, type CompanySettings, type UserAccount, type UserRole } from '../types'

const V1_KEY = 'heavyops-demo-v1'
export const STORAGE_KEY = 'heavyops-v2'

function asStatus(value: unknown): EstimateStatus {
  if (value === 'Submitted' || value === 'Won' || value === 'Lost' || value === 'Bidding') return value
  if (value === 'Awarded' || value === 'Pushed') return 'Won'
  return 'Bidding'
}

function migrateActivity(activity: Partial<Activity> & { id: string }): Activity {
  return {
    id: activity.id,
    code: activity.code ?? 'A',
    description: activity.description ?? '',
    quantity: activity.quantity ?? 0,
    unit: activity.unit ?? 'LS',
    calendarHrs: activity.calendarHrs ?? 10,
    shiftHrs: activity.shiftHrs ?? 10,
    prodMode: activity.prodMode ?? 'UH',
    prodRate: activity.prodRate ?? 1,
    crewCode: activity.crewCode ?? '',
    crewHours: activity.crewHours ?? 0,
    crewSize: activity.crewSize ?? 6,
    productivity: activity.productivity ?? activity.prodRate ?? 1,
    crewComplement: activity.crewComplement ?? '',
    resources: activity.resources ?? [],
  }
}

function migrateEstimate(raw: Partial<Estimate> & { id: string; status?: unknown }): Estimate {
  return {
    id: raw.id,
    number: raw.number ?? 'EST-NEW',
    name: raw.name ?? 'Untitled estimate',
    owner: raw.owner ?? '',
    location: raw.location ?? '',
    bidDate: raw.bidDate ?? '',
    status: asStatus(raw.status),
    bondPct: raw.bondPct ?? 1,
    overheadPct: raw.overheadPct ?? 8,
    taxPct: raw.taxPct ?? 0,
    profitPct: raw.profitPct ?? 7,
    indirects: raw.indirects ?? 0,
    balanced: raw.balanced ?? true,
    competitors: raw.competitors ?? [],
    convertedJobId: raw.convertedJobId,
    bidItems: (raw.bidItems ?? []).map((item) => ({
      id: item.id,
      number: item.number,
      description: item.description,
      quantity: item.quantity,
      unit: item.unit,
      unbalancedUnitPrice: item.unbalancedUnitPrice ?? null,
      activities: (item.activities ?? []).map((activity) => migrateActivity(activity)),
    })),
  }
}

function migrateLine(line: Partial<TimeCardLine> & { costCodeId: string }, card: Partial<TimeCard>): TimeCardLine {
  return {
    id: line.id ?? uid('tl'),
    costCodeId: line.costCodeId,
    employeeId: line.employeeId ?? '',
    laborClassId: line.laborClassId ?? '',
    regularHrs: line.regularHrs ?? 0,
    otHrs: line.otHrs ?? 0,
    dtHrs: line.dtHrs ?? 0,
    equipmentId: line.equipmentId ?? '',
    equipHrs: line.equipHrs ?? 0,
    qtyInstalled: line.qtyInstalled ?? 0,
    laborRate: line.laborRate ?? card.laborRate ?? 32.5,
    burdenPct: line.burdenPct ?? card.burdenPct ?? 36,
    equipRate: line.equipRate ?? card.equipRate ?? 118,
  }
}

function migrateCard(card: Partial<TimeCard> & { id: string; jobId: string }): TimeCard {
  return {
    id: card.id,
    jobId: card.jobId,
    date: card.date ?? '',
    foreman: card.foreman ?? '',
    weather: card.weather ?? '',
    shift: card.shift ?? 'Day',
    diary: card.diary ?? '',
    crewSize: card.crewSize ?? 0,
    laborRate: card.laborRate ?? 32.5,
    burdenPct: card.burdenPct ?? 36,
    equipRate: card.equipRate ?? 118,
    lines: (card.lines ?? []).map((line) => migrateLine(line, card)),
  }
}

function migrateEquipment(raw: Partial<Equipment> & { id: string }): Equipment {
  const statusRaw = String(raw.status ?? 'Active')
  const status: Equipment['status'] =
    statusRaw === 'Down' || statusRaw === 'In Shop'
      ? 'Down'
      : statusRaw === 'Retired'
        ? 'Retired'
        : statusRaw === 'PM Due'
          ? 'PM Due'
          : 'Active'
  return {
    id: raw.id,
    code: raw.code ?? '',
    name: raw.name ?? '',
    makeModel: raw.makeModel ?? raw.name ?? '',
    klass: raw.klass ?? '',
    hourMeter: raw.hourMeter ?? 0,
    mileMeter: raw.mileMeter ?? 0,
    pmInterval: raw.pmInterval ?? 250,
    lastPmHours: raw.lastPmHours ?? 0,
    hourlyRate: raw.hourlyRate ?? (raw.ownershipRate ?? 0) + (raw.operatingRate ?? 0),
    status,
    assignedJobId: raw.assignedJobId ?? null,
    preTrip: raw.preTrip ?? 'Due',
    ownershipRate: raw.ownershipRate ?? 0,
    operatingRate: raw.operatingRate ?? 0,
  }
}

function migrateWorkOrder(raw: Partial<WorkOrder> & { id: string }): WorkOrder {
  const statusRaw = String(raw.status ?? 'Open')
  return {
    id: raw.id,
    equipmentId: raw.equipmentId ?? '',
    number: raw.number ?? 'WO',
    description: raw.description ?? '',
    priority: raw.priority ?? 'Normal',
    status: statusRaw === 'Complete' || statusRaw === 'Closed' ? 'Closed' : statusRaw === 'In Progress' ? 'In Progress' : 'Open',
    opened: raw.opened ?? '',
    hours: raw.hours ?? 0,
    partsCost: raw.partsCost ?? 0,
    laborCost: raw.laborCost ?? 0,
    isPm: raw.isPm ?? false,
  }
}

function migrateDispatch(raw: Partial<DispatchAssignment> & { id: string }): DispatchAssignment {
  const weekStart = startOfWeek()
  const dayMap: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5 }
  const date = raw.date ?? addDays(weekStart, dayMap[raw.day ?? 'Mon'] ?? 0)
  return {
    id: raw.id,
    date,
    day: raw.day ?? weekdayLabel(date),
    shift: raw.shift ?? 'Day',
    jobId: raw.jobId ?? '',
    kind: raw.kind ?? 'crew',
    resourceId: raw.resourceId ?? '',
    resourceName: raw.resourceName ?? '',
  }
}

function migrateSafety(raw: Record<string, unknown>): SafetyRecord {
  const kindRaw = String(raw.kind ?? raw.type ?? 'JHA')
  const kind: SafetyRecord['kind'] =
    kindRaw === 'Toolbox Talk' || kindRaw === 'Inspection' || kindRaw === 'Incident' || kindRaw === 'Near Miss' ? kindRaw : 'JHA'
  return {
    id: String(raw.id ?? uid('sf')),
    jobId: String(raw.jobId ?? ''),
    date: String(raw.date ?? ''),
    kind,
    status: raw.status === 'Closed' ? 'Closed' : 'Open',
    topic: String(raw.topic ?? ''),
    foreman: String(raw.foreman ?? ''),
    crewSigned: Number(raw.crewSigned ?? 0),
    crewSize: Number(raw.crewSize ?? 0),
    attendees: Array.isArray(raw.attendees) ? (raw.attendees as string[]) : [],
    hazards: String(raw.hazards ?? ''),
    notes: String(raw.notes ?? ''),
    equipmentId: raw.equipmentId ? String(raw.equipmentId) : undefined,
    inspectionItems: Array.isArray(raw.inspectionItems) ? (raw.inspectionItems as SafetyRecord['inspectionItems']) : undefined,
    workOrderId: raw.workOrderId ? String(raw.workOrderId) : undefined,
    severity: raw.severity as SafetyRecord['severity'],
  }
}

function migrateCompany(raw: Partial<CompanySettings> | undefined): CompanySettings {
  const fallback = defaultCompany()
  const name = raw?.name ?? fallback.name
  return defaultCompany({
    ...raw,
    name,
    city: raw?.city ?? fallback.city,
    location: raw?.location ?? raw?.city ?? fallback.location,
    initials: raw?.initials || name.slice(0, 2).toUpperCase() || fallback.initials,
  })
}

function migrateUsers(raw: unknown): UserAccount[] {
  if (!Array.isArray(raw) || raw.length === 0) return defaultUsers()
  return raw.map((row, index) => {
    const item = row as Partial<UserAccount>
    const role = USER_ROLES.includes(item.role as UserRole) ? (item.role as UserRole) : 'Superintendent'
    return {
      id: item.id ?? `usr-${index}`,
      name: item.name ?? 'Team member',
      email: item.email ?? '',
      role,
      active: item.active ?? true,
      title: item.title ?? role,
    }
  })
}

function migrateAi(raw: Partial<AiSettings> | undefined): AiSettings {
  const fallback = defaultAiSettings()
  const provider = raw?.provider === 'cloud-llm' || raw?.provider === 'byo-api' ? raw.provider : 'local-rules'
  return {
    provider,
    endpoint: raw?.endpoint ?? fallback.endpoint,
    model: raw?.model ?? fallback.model,
  }
}

export function normalizeState(raw: unknown): AppState {
  const blank = createBlankState()
  if (!raw || typeof raw !== 'object') return createSeedState()
  const data = raw as Partial<AppState> & { safety?: unknown[] }
  const estimates = (data.estimates ?? []).map((row) => migrateEstimate(row as Estimate))
  const jobs = data.jobs ?? []
  const previewRole = USER_ROLES.includes(data.previewRole as UserRole) ? (data.previewRole as UserRole) : 'Owner / Admin'
  return {
    schemaVersion: SCHEMA_VERSION,
    company: migrateCompany(data.company),
    rateBook: data.rateBook ?? createSeedRateBook(),
    estimates,
    jobs,
    timecards: (data.timecards ?? []).map((card) => migrateCard(card)),
    fieldNotes: data.fieldNotes ?? [],
    tmTickets: data.tmTickets ?? [],
    changeOrders: data.changeOrders ?? [],
    dispatch: (data.dispatch ?? []).map((row) => migrateDispatch(row)),
    equipment: (data.equipment ?? []).map((row) => migrateEquipment(row)),
    meterReadings: data.meterReadings ?? [],
    fuelEntries: data.fuelEntries ?? [],
    workOrders: (data.workOrders ?? []).map((row) => migrateWorkOrder(row)),
    safety: (data.safety ?? []).map((row) => migrateSafety(row as unknown as Record<string, unknown>)),
    incidentFreeSince: data.incidentFreeSince ?? blank.incidentFreeSince,
    activeEstimateId: data.activeEstimateId ?? estimates[0]?.id ?? '',
    activeJobId: data.activeJobId ?? jobs[0]?.id ?? '',
    selectedBidItemId: data.selectedBidItemId ?? estimates[0]?.bidItems[0]?.id ?? '',
    selectedActivityId: data.selectedActivityId ?? estimates[0]?.bidItems[0]?.activities[0]?.id ?? '',
    users: migrateUsers(data.users),
    previewRole,
    enabledModules: { ...defaultEnabledModules(), ...(data.enabledModules ?? {}) },
    ai: migrateAi(data.ai),
  }
}

export function loadState(): AppState {
  try {
    const current = localStorage.getItem(STORAGE_KEY)
    if (current) return normalizeState(JSON.parse(current))
    const legacy = localStorage.getItem(V1_KEY)
    if (legacy) return normalizeState(JSON.parse(legacy))
    return createSeedState()
  } catch {
    return createSeedState()
  }
}

export function persistState(state: AppState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
}
