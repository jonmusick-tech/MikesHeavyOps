export type ResourceKind =
  | 'Labor'
  | 'Equipment'
  | 'Permanent Material'
  | 'Construction Material'
  | 'Subcontract'
  | 'Trucking'

export type ProdMode = 'UH' | 'US' | 'UD'

export type EstimateStatus = 'Bidding' | 'Submitted' | 'Awarded' | 'Pushed'
export type JobStatus = 'Active' | 'Closeout'
export type PcoStatus = 'Draft' | 'Submitted' | 'Approved'
export type WorkOrderStatus = 'Open' | 'In Progress' | 'Complete'
export type PreTripStatus = 'Pass' | 'Fail' | 'Due'
export type EquipmentStatus = 'Available' | 'On Job' | 'In Shop' | 'Down'
export type SafetyType = 'JHA' | 'Toolbox Talk'
export type DispatchKind = 'foreman' | 'crew' | 'equipment'
export type CostFlag = 'green' | 'amber' | 'red'
export type RouteId =
  | 'overview'
  | 'bid-entry'
  | 'bid-summary'
  | 'job-cost'
  | 'timecard'
  | 'production'
  | 'changes'
  | 'dispatch'
  | 'fleet'
  | 'safety'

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
  profitPct: number
  indirects: number
  balanced: boolean
  competitors: CompetitorBid[]
  bidItems: BidItem[]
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
  costCodeId: string
  regularHrs: number
  otHrs: number
  dtHrs: number
  equipHrs: number
  qtyInstalled: number
}

export interface TimeCard {
  id: string
  jobId: string
  date: string
  foreman: string
  weather: string
  diary: string
  crewSize: number
  laborRate: number
  burdenPct: number
  equipRate: number
  lines: TimeCardLine[]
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
}

export interface DispatchAssignment {
  id: string
  day: string
  jobId: string
  kind: DispatchKind
  resourceId: string
  resourceName: string
}

export interface Equipment {
  id: string
  code: string
  name: string
  klass: string
  hourMeter: number
  pmInterval: number
  lastPmHours: number
  status: EquipmentStatus
  assignedJobId: string | null
  preTrip: PreTripStatus
  ownershipRate: number
  operatingRate: number
}

export interface WorkOrder {
  id: string
  equipmentId: string
  number: string
  description: string
  priority: 'Low' | 'Normal' | 'High'
  status: WorkOrderStatus
  opened: string
  hours: number
}

export interface SafetyLog {
  id: string
  jobId: string
  date: string
  type: SafetyType
  topic: string
  foreman: string
  crewSigned: number
  crewSize: number
  hazards: string
}

export interface AppState {
  estimates: Estimate[]
  jobs: Job[]
  timecards: TimeCard[]
  changeOrders: ChangeOrder[]
  dispatch: DispatchAssignment[]
  equipment: Equipment[]
  workOrders: WorkOrder[]
  safety: SafetyLog[]
  incidentFreeSince: string
  activeEstimateId: string
  activeJobId: string
  selectedBidItemId: string
  selectedActivityId: string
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
  flag: CostFlag
}
