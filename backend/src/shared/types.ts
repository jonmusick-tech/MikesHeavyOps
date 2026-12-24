// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { Capability, Certification, JobSite, Lang, OpsState } from './typesOps'

export type ResourceKind =
  | 'Labor'
  | 'Equipment'
  | 'Permanent Material'
  | 'Construction Material'
  | 'Subcontract'
  | 'Trucking'

export type ProdMode = 'UH' | 'US' | 'UD'

export type EstimateStatus = 'Bidding' | 'Submitted' | 'Won' | 'Lost'
export type JobStatus = 'Active' | 'Closeout'
export type PcoStatus = 'Draft' | 'Submitted' | 'Approved'
export type WorkOrderStatus = 'Open' | 'In Progress' | 'Closed'
export type WorkOrderPriority = 'Low' | 'Normal' | 'High' | 'Critical'
export type PreTripStatus = 'Pass' | 'Fail' | 'Due'
export type EquipmentStatus = 'Active' | 'Down' | 'PM Due' | 'Retired'
export type SafetyKind = 'JHA' | 'Toolbox Talk' | 'Inspection' | 'Incident' | 'Near Miss'
export type SafetyStatus = 'Open' | 'Closed'
export type DispatchKind = 'foreman' | 'crew' | 'equipment'
export type DispatchShift = 'Day' | 'Night'
export type CostFlag = 'green' | 'amber' | 'red'
export type TmStatus = 'Draft' | 'Submitted' | 'Approved'
export type RouteId =
  | 'overview'
  | 'bid-entry'
  | 'bid-summary'
  | 'job-cost'
  | 'timecard'
  | 'production'
  | 'diary'
  | 'changes'
  | 'dispatch'
  | 'fleet'
  | 'safety'
  | 'rate-book'
  | 'data-tools'
  | 'copilot'
  | 'admin'
  | 'my-day'
  | 'my-week'
  | 'huddle'
  | 'my-month'
  | 'portfolio'
  | 'platform'
  | 'voice-log'
  | 'takt'
  | 'cut-stock'
  | 'weather'
  | 'crew-load'
  | 'telemetry'
  | 'risk'
  | 'quality'
  | 'briefings'
  | 'harness'
  | 'economics'

export type UserRole = 'Day Worker' | 'Site Boss' | 'Superintendent' | 'Project Manager' | 'Admin'

export type ModuleStatus = 'active' | 'planned'

export type ModuleSectionId = 'perspectives' | 'profit' | 'operations' | 'fleet' | 'intelligence' | 'admin'

export type AiProviderKind = 'local-rules' | 'cloud-llm' | 'byo-api'

export interface Resource {
  id: string
  code: string
  description: string
  kind: ResourceKind
  qty: number
  unit: string
  unitCost: number
  burdenPct: number
  ownershipRate: number
  operatingRate: number
  crewTied: boolean
  rateBookId?: string
}

export interface Activity {
  id: string
  code: string
  description: string
  quantity: number
  unit: string
  calendarHrs: number
  shiftHrs: number
  prodMode: ProdMode
  prodRate: number
  crewCode: string
  crewHours: number
  crewSize: number
  productivity: number
  crewComplement: string
  resources: Resource[]
}

export interface BidItem {
  id: string
  number: string
  description: string
  quantity: number
  unit: string
  activities: Activity[]
  unbalancedUnitPrice: number | null
}

export interface CompetitorBid {
  name: string
  amount: number
}

export interface Estimate {
  id: string
  number: string
  name: string
  owner: string
  location: string
  bidDate: string
  status: EstimateStatus
  bondPct: number
  overheadPct: number
  taxPct: number
  profitPct: number
  indirects: number
  balanced: boolean
  competitors: CompetitorBid[]
  bidItems: BidItem[]
  convertedJobId?: string
}

export interface CostCode {
  id: string
  code: string
  description: string
  unit: string
  budgetQty: number
  budgetCost: number
  budgetManhours: number
  estProdRate: number
  estCrew: string
  laborBudget: number
  burdenBudget: number
  equipOwnBudget: number
  equipOpBudget: number
  permMatBudget: number
  constMatBudget: number
  subBudget: number
  truckBudget: number
}

export interface TimeCardLine {
  id: string
  costCodeId: string
  employeeId: string
  laborClassId: string
  regularHrs: number
  otHrs: number
  dtHrs: number
  equipmentId: string
  equipHrs: number
  qtyInstalled: number
  laborRate: number
  burdenPct: number
  equipRate: number
}

export interface TimeCard {
  id: string
  jobId: string
  date: string
  foreman: string
  weather: string
  shift: DispatchShift
  diary: string
  crewSize: number
  laborRate: number
  burdenPct: number
  equipRate: number
  lines: TimeCardLine[]
}

export interface FieldNote {
  id: string
  jobId: string
  date: string
  author: string
  weather: string
  notes: string
}

export interface TmLaborLine {
  id: string
  employeeId: string
  description: string
  hours: number
  rate: number
}

export interface TmEquipLine {
  id: string
  equipmentId: string
  description: string
  hours: number
  rate: number
}

export interface TmMaterialLine {
  id: string
  materialId: string
  description: string
  qty: number
  unit: string
  unitCost: number
}

export interface TmTicket {
  id: string
  jobId: string
  number: string
  date: string
  title: string
  costCodeId: string
  status: TmStatus
  notes: string
  labor: TmLaborLine[]
  equipment: TmEquipLine[]
  materials: TmMaterialLine[]
}

export interface ChangeOrder {
  id: string
  jobId: string
  number: string
  title: string
  costCodeId: string
  amount: number
  status: PcoStatus
  tm: boolean
  notes: string
  /** Voice record that backs this change. */
  voiceId?: string
}

export interface Job {
  id: string
  number: string
  name: string
  owner: string
  location: string
  contractValue: number
  startDate: string
  status: JobStatus
  costCodes: CostCode[]
  sourceEstimateId?: string
  site?: JobSite
}

export interface DispatchAssignment {
  id: string
  date: string
  day: string
  shift: DispatchShift
  jobId: string
  kind: DispatchKind
  resourceId: string
  resourceName: string
}

export interface Equipment {
  id: string
  code: string
  name: string
  makeModel: string
  klass: string
  hourMeter: number
  mileMeter: number
  pmInterval: number
  lastPmHours: number
  hourlyRate: number
  status: EquipmentStatus
  assignedJobId: string | null
  preTrip: PreTripStatus
  ownershipRate: number
  operatingRate: number
}

export interface MeterReading {
  id: string
  equipmentId: string
  date: string
  hours: number
  miles: number
  notes: string
}

export interface FuelEntry {
  id: string
  equipmentId: string
  date: string
  gallons: number
  cost: number
  meterHours: number
  notes: string
}

export interface WorkOrder {
  id: string
  equipmentId: string
  number: string
  description: string
  priority: WorkOrderPriority
  status: WorkOrderStatus
  opened: string
  hours: number
  partsCost: number
  laborCost: number
  isPm: boolean
}

export interface InspectionItem {
  id: string
  label: string
  pass: boolean
  notes: string
}

export interface SafetyRecord {
  id: string
  jobId: string
  date: string
  kind: SafetyKind
  status: SafetyStatus
  topic: string
  foreman: string
  crewSigned: number
  crewSize: number
  attendees: string[]
  hazards: string
  notes: string
  equipmentId?: string
  inspectionItems?: InspectionItem[]
  workOrderId?: string
  severity?: 'Low' | 'Medium' | 'High'
}

export interface LaborClass {
  id: string
  code: string
  name: string
  baseRate: number
  burdenPct: number
}

export interface Employee {
  id: string
  name: string
  laborClassId: string
  role: 'Foreman' | 'Operator' | 'Laborer' | 'Driver' | 'Superintendent' | 'Other'
  active: boolean
  lang?: Lang
  phone?: string
  certs?: Certification[]
  /** Hours worked in the trailing seven days and current run of consecutive days. */
  weekHours?: number
  daysStraight?: number
}

export interface EquipmentClassRate {
  id: string
  code: string
  name: string
  klass: string
  ownershipRate: number
  operatingRate: number
}

export interface MaterialRate {
  id: string
  code: string
  description: string
  unit: string
  unitCost: number
  kind: 'Permanent Material' | 'Construction Material' | 'Trucking'
}

export interface SubcontractorRate {
  id: string
  code: string
  name: string
  unit: string
  unitCost: number
}

export interface RateBook {
  laborClasses: LaborClass[]
  employees: Employee[]
  equipmentClasses: EquipmentClassRate[]
  materials: MaterialRate[]
  subcontractors: SubcontractorRate[]
}

export interface CompanySettings {
  name: string
  city: string
  location: string
  defaultOverheadPct: number
  defaultBondPct: number
  defaultTaxPct: number
  defaultProfitPct: number
  accent: string
  initials: string
  lat: number
  lon: number
}

export interface UserAccount {
  id: string
  name: string
  email: string
  role: UserRole
  active: boolean
  title: string
}

export interface AiSettings {
  provider: AiProviderKind
  endpoint: string
  model: string
}

export interface AppState extends OpsState {
  schemaVersion: number
  company: CompanySettings
  rateBook: RateBook
  estimates: Estimate[]
  jobs: Job[]
  timecards: TimeCard[]
  fieldNotes: FieldNote[]
  tmTickets: TmTicket[]
  changeOrders: ChangeOrder[]
  dispatch: DispatchAssignment[]
  equipment: Equipment[]
  meterReadings: MeterReading[]
  fuelEntries: FuelEntry[]
  workOrders: WorkOrder[]
  safety: SafetyRecord[]
  incidentFreeSince: string
  activeEstimateId: string
  activeJobId: string
  selectedBidItemId: string
  selectedActivityId: string
  users: UserAccount[]
  previewRole: UserRole
  rbac: Record<UserRole, Capability[]>
  enabledModules: Record<string, boolean>
  ai: AiSettings
}

export interface CostBreakdown {
  labor: number
  burden: number
  equipOwn: number
  equipOp: number
  permMat: number
  constMat: number
  subcontract: number
  trucking: number
  direct: number
  manhours: number
}

export interface BidItemTotals extends CostBreakdown {
  quantity: number
  unitDirect: number
  bidPrice: number
  unitBid: number
}

export interface EstimateTotals extends CostBreakdown {
  indirects: number
  bond: number
  overhead: number
  tax: number
  profit: number
  markup: number
  bidTotal: number
}

export interface CostCodeActuals {
  qtyInstalled: number
  laborHrs: number
  laborCost: number
  equipHrs: number
  equipCost: number
  actualCost: number
  pctComplete: number
  earnedValue: number
  projectedCost: number
  costVariance: number
  actualProdRate: number
  budgetUnitCost: number
  actualUnitCost: number
  flag: CostFlag
}

export const SCHEMA_VERSION = 4

export const USER_ROLES: UserRole[] = ['Day Worker', 'Site Boss', 'Superintendent', 'Project Manager', 'Admin']
export const UNITS = ['CY', 'TON', 'LF', 'SF', 'SY', 'EA', 'LS', 'AC', 'HR', 'TN', 'GAL'] as const
