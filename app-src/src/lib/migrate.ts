import { createBlankState, createSeedState, withSonoranOps } from '../data/seed'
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
import { SCHEMA_VERSION, type AiSettings, type CompanySettings, type UserAccount } from '../types'
import { emptyOps } from '../data/seedOps'
import type { Attachment, Crew, OpsState, QualityFlag, VoiceRecord } from '../typesOps'
import { asRole, normalizeRbac } from './rbac'
import { workdayToday } from './format'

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
    const role = asRole(item.role)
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

/** Crews v1 kept as constants. A company that dispatched them keeps the same ids. */
const V1_CREWS: Crew[] = [
  { id: 'crew-exc', code: 'EXC-01', name: 'Earthwork', nameEs: 'Excavación', foremanId: '', memberIds: [], color: '#b86e00' },
  { id: 'crew-pipe', code: 'PIPE-02', name: 'Pipe', nameEs: 'Tubería', foremanId: '', memberIds: [], color: '#1f6fb2' },
  { id: 'crew-pave', code: 'PAVE-01', name: 'Paving', nameEs: 'Pavimento', foremanId: '', memberIds: [], color: '#3c4a57' },
  { id: 'crew-abc', code: 'ABC-01', name: 'Base', nameEs: 'Base', foremanId: '', memberIds: [], color: '#1f7a4d' },
]

const list = <T,>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])

function migrateOps(data: Partial<AppState>): OpsState {
  const base = emptyOps(workdayToday())
  const optimizer = data.optimizer
  return {
    crews: Array.isArray(data.crews) ? data.crews : V1_CREWS,
    tasks: list(data.tasks),
    gates: list(data.gates),
    haulTickets: list(data.haulTickets),
    voiceLog: list<VoiceRecord>(data.voiceLog).map((row) => ({ ...row, audioSeconds: row.audioSeconds ?? 0, attachmentIds: row.attachmentIds ?? [], geo: row.geo ?? null })),
    shifts: list(data.shifts),
    locationPolicy: { ...base.locationPolicy, ...data.locationPolicy },
    flags: list<QualityFlag>(data.flags).map((row) => ({ ...row, geo: row.geo ?? null })),
    attachments: list<Attachment>(data.attachments).map((row) => ({ ...row, geo: row.geo ?? null })),
    harness: { ...base.harness, ...data.harness },
    harnessHistory: list(data.harnessHistory),
    briefings: list(data.briefings),
    usage: list(data.usage),
    spendCaps: { ...base.spendCaps, ...data.spendCaps },
    economics: { ...base.economics, ...data.economics },
    audit: list(data.audit),
    syncedSeq: data.syncedSeq ?? 0,
    notices: list(data.notices),
    savings: list(data.savings),
    optimizer: {
      takt: { ...base.optimizer.takt, ...optimizer?.takt },
      cut: { ...base.optimizer.cut, ...optimizer?.cut },
      pour: { ...base.optimizer.pour, ...optimizer?.pour },
      crewload: { ...base.optimizer.crewload, ...optimizer?.crewload },
      fleet: { ...base.optimizer.fleet, ...optimizer?.fleet },
    },
    jsaSigned: data.jsaSigned ?? {},
    actingEmployeeId: data.actingEmployeeId ?? '',
    workerLang: data.workerLang === 'es' ? 'es' : 'en',
    demoAnchor: data.demoAnchor ?? '',
  }
}

export function normalizeState(raw: unknown): AppState {
  const blank = createBlankState()
  if (!raw || typeof raw !== 'object') return createSeedState()
  const data = raw as Partial<AppState> & { safety?: unknown[] }
  const estimates = (data.estimates ?? []).map((row) => migrateEstimate(row as Estimate))
  const jobs = data.jobs ?? []
  const isV1 = !Array.isArray(data.crews)
  const state: AppState = {
    schemaVersion: SCHEMA_VERSION,
    ...migrateOps(data),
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
    previewRole: asRole(data.previewRole, 'Admin'),
    rbac: normalizeRbac(data.rbac),
    enabledModules: { ...defaultEnabledModules(), ...(data.enabledModules ?? {}) },
    ai: migrateAi(data.ai),
  }
  const isSample = jobs.some((job) => job.id === 'job-i10') && jobs.some((job) => job.id === 'job-marana')
  return isV1 && isSample ? withSonoranOps(state) : state
}

