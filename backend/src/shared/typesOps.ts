// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
/** HeavyOps v2 domain types: crews, tasks, readiness gates, voice evidence, optimizers, audit. */

export type Lang = 'en' | 'es'
export type DetectedLang = Lang | 'mixed'

export type Capability =
  | 'page.myday'
  | 'page.week'
  | 'page.huddle'
  | 'page.month'
  | 'page.portfolio'
  | 'page.estimating'
  | 'page.jobcost'
  | 'page.field'
  | 'page.production'
  | 'page.changes'
  | 'page.dispatch'
  | 'page.fleet'
  | 'page.safety'
  | 'page.optimizers'
  | 'page.risk'
  | 'page.copilot'
  | 'page.voicelog'
  | 'page.ratebook'
  | 'see.cost'
  | 'see.pay'
  | 'see.margin'
  | 'view.brief'
  | 'view.lookahead'
  | 'view.progress'
  | 'view.safetyTrends'
  | 'view.crews'
  | 'do.flag'
  | 'do.triage'
  | 'do.ownWork'
  | 'do.schedule'
  | 'do.dispatch'
  | 'do.fleet'
  | 'do.safety'
  | 'do.jobs'
  | 'do.approveCO'
  | 'do.onboard'
  | 'do.admin'

export type TaskStatus = 'ready' | 'in-progress' | 'paused' | 'blocked' | 'delayed' | 'done'

export type WeatherSensitivity = 'none' | 'concrete' | 'asphalt' | 'trench' | 'coating' | 'earthwork'

export interface CrewTask {
  id: string
  jobId: string
  title: string
  titleEs: string
  target: string
  targetEs: string
  crewId: string
  zone: string
  costCodeId: string
  /** Planned calendar date (ISO) and clock hour (24h, decimals allowed). */
  date: string
  startHour: number
  hours: number
  status: TaskStatus
  /** Extra hours reported from the field on top of the booked duration. */
  delayHrs: number
  delayReason: string
  dependsOn: string[]
  equipmentIds: string[]
  weather: WeatherSensitivity
  critical: boolean
  startedAt?: string
  finishedAt?: string
}

export interface Crew {
  id: string
  code: string
  name: string
  nameEs: string
  foremanId: string
  memberIds: string[]
  color: string
}

export type GateKind = 'locate' | 'permit' | 'traffic' | 'inspection' | 'delivery' | 'subcontractor'

export interface ReadinessGate {
  id: string
  jobId: string
  taskIds: string[]
  kind: GateKind
  title: string
  ref: string
  needBy: string
  /** Ticket or permit expiry, when the gate can lapse after it was confirmed. */
  expires?: string
  leadDays: number
  status: 'open' | 'confirmed'
  rainSensitive: boolean
  exposure: number
  contact: string
}

export interface Certification {
  id: string
  name: string
  expires: string
}

export interface HaulTicket {
  id: string
  jobId: string
  date: string
  material: string
  supplier: string
  invoicedLoads: number
  scaleLoads: number
  invoicedTons: number
  scaleTons: number
  unitPrice: number
  status: 'open' | 'disputed' | 'matched'
}

export type FlagKind = 'number' | 'unit' | 'meridiem' | 'homophone' | 'glossary' | 'name' | 'equipment' | 'task'

export interface FlagOption {
  label: string
  value: string | number
}

export interface TranscriptFlag {
  id: string
  kind: FlagKind
  /** Exact characters in the raw transcript, addressed by offset so the raw text is never rewritten. */
  heard: string
  start: number
  end: number
  suggestion: string
  reason: string
  confidence: number
  /** True when a person has to pick an option before linked fields can post. */
  confirm: boolean
  options: FlagOption[]
  links: { fieldId: string; key: string }[]
}

export type DistilledKind =
  | 'task-update'
  | 'hours'
  | 'absence'
  | 'equipment-status'
  | 'equipment-assign'
  | 'material-installed'
  | 'material-need'
  | 'delay'
  | 'change-order'
  | 'safety'
  | 'diary'
  | 'add-equipment'
  | 'add-employee'
  | 'create-job'
  | 'create-task'

export type FieldValues = Record<string, string | number>

export interface DistilledField {
  id: string
  kind: DistilledKind
  confidence: number
  values: FieldValues
}

export interface VoiceDecision {
  at: string
  by: string
  fieldId: string
  status: 'accepted' | 'edited' | 'dismissed'
  values: FieldValues
  /** Record written into live state, when one was created. */
  ref?: string
}

export interface FlagResolution {
  at: string
  by: string
  flagId: string
  value: string | number
}

export interface VoiceRecord {
  id: string
  rawTranscript: string
  detectedLang: DetectedLang
  pairedEnglish: string
  pairedSpanish: string
  /** Who produced the paired text: scripted demo pair, local glossary gloss, or a cloud translator. */
  pairedSource: 'demo-script' | 'glossary' | 'cloud'
  timestampIso: string
  authorId: string
  authorName: string
  authorRole: string
  jobId: string
  taskId: string
  noiseScore: number
  engine: string
  audioSeconds: number
  attachmentIds: string[]
  geo: GeoStamp | null
  flags: TranscriptFlag[]
  distilledFields: DistilledField[]
  /** Append-only history. The transcript, flags, and proposals above are never edited. */
  resolutions: FlagResolution[]
  decisions: VoiceDecision[]
}

export interface AuditEvent {
  seq: number
  at: string
  actor: string
  role: string
  type: string
  summary: string
  prev: string
  hash: string
}

export interface CrewNotice {
  id: string
  at: string
  date: string
  employeeId: string
  lang: Lang
  channel: 'preview' | 'sms-link'
  body: string
}

export type SavingsModule = 'takt' | 'cutstock' | 'weather' | 'crewload' | 'fleet' | 'risk'

export interface SavingsEntry {
  id: string
  key: string
  module: SavingsModule
  jobId: string
  title: string
  amount: number
  at: string
  detail: string
}

export type TaskType = 'trench' | 'mass-ex' | 'grading' | 'backfill' | 'haul'
export type SoilId = 'sand' | 'clay' | 'caliche' | 'rock' | 'wet'

export interface TaktInputs {
  taskId: string
  taskType: TaskType
  soil: SoilId
  lengthFt: number
  widthFt: number
  depthFt: number
  volumeBcy: number
  machineId: string
  bookedHours: number
  crewBurn: number
  downstreamBurn: number
  haulMiles: number
  trucks: number
  truckCy: number
  haulOff: boolean
  swapCost: number
}

export interface CutPiece {
  id: string
  label: string
  /** Inches. */
  length: number
  qty: number
}

export interface StockLength {
  id: string
  /** Inches. */
  length: number
  price: number
}

export interface CutInputs {
  jobId: string
  material: string
  stocks: StockLength[]
  remnants: number[]
  kerf: number
  /** Extra length consumed at each coupled or belled joint, inches. */
  jointAllowance: number
  /** Drops at or above this length go back in the rack, inches. */
  reusableMin: number
  pieces: CutPiece[]
}

export interface PourInputs {
  taskId: string
  date: string
  startHour: number
  volumeCy: number
  costPerCy: number
  areaSf: number
  concreteTempF: number
  crewBurn: number
}

export interface CrewLoadInputs {
  jobId: string
  slipHours: number
  crewSize: number
  baseRate: number
  burdenPct: number
  equipBurn: number
  otHoursPerDay: number
  weeklyHours: number
  floatDays: number
  ldPerDay: number
  overheadPerDay: number
  mobCost: number
  supervisionPerDay: number
  resequencePct: number
  resequenceCost: number
}

export interface FleetInputs {
  dieselPrice: number
  idleTargetPct: number
}

export interface OptimizerInputs {
  takt: TaktInputs
  cut: CutInputs
  pour: PourInputs
  crewload: CrewLoadInputs
  fleet: FleetInputs
}

export interface JobSite {
  address: string
  gate: string
  gateEs: string
  parking: string
  parkingEs: string
  superName: string
  superPhone: string
  lat: number
  lon: number
  endDate: string
  ldPerDay: number
  overheadPerDay: number
}

/**
 * How much the company is allowed to know about where people are.
 * geofence-ping: one reading at clock-in and one at clock-out. active-breadcrumbs: periodic readings while clocked in.
 * fleet-only: machines report location, people never do.
 */
export type LocationMode = 'geofence-ping' | 'active-breadcrumbs' | 'fleet-only'

export interface LocationPolicy {
  mode: LocationMode
  geofenceRadiusM: number
  breadcrumbMinutes: number
  retentionDays: number
}

/** Kept beside the evidence record, never read back out of image bytes. */
export interface GeoStamp {
  latitude: number
  longitude: number
  accuracyM: number
  capturedAt: string
  source: 'device' | 'sample'
}

/** One shift. Location can only be attached between clockIn and clockOut. */
export interface Shift {
  id: string
  employeeId: string
  jobId: string
  clockIn: string
  clockOut: string
  consentAt: string
  mode: LocationMode
  inGeo: GeoStamp | null
  outGeo: GeoStamp | null
  /** Null when no reading was taken. */
  insideSite: boolean | null
  breadcrumbs: GeoStamp[]
}

export type AttachmentKind = 'photo' | 'video' | 'pdf' | 'plan' | 'file'

export interface EvidenceLinks {
  jobId?: string
  taskId?: string
  voiceId?: string
  flagId?: string
}

/** Metadata only. Bytes live in IndexedDB on this device, or in tenant-scoped object storage behind the API. */
export interface Attachment {
  id: string
  name: string
  mime: string
  bytes: number
  kind: AttachmentKind
  /** SHA-256 of the original bytes. Null when the browser has no Web Crypto (plain HTTP). */
  sha256: string | null
  capturedAt: string
  addedBy: string
  addedRole: string
  links: EvidenceLinks
  /** Small JPEG preview as a data URL. */
  thumb: string
  storage: 'device' | 'session' | 'remote'
  geo: GeoStamp | null
}

export type FlagReportKind = 'safety' | 'spec' | 'defect' | 'rework'
export type FlagSeverity = 'low' | 'medium' | 'high' | 'stop-work'
export type FlagStatus = 'new' | 'acknowledged' | 'in-progress' | 'fixed' | 'verified'

/** "Quality is everyone's job": raised by any role, on any task. */
export interface QualityFlag {
  id: string
  number: string
  at: string
  jobId: string
  taskId: string
  kind: FlagReportKind
  severity: FlagSeverity
  title: string
  detail: string
  reporterId: string
  reportedBy: string
  reportedRole: string
  ownerRole: string
  ownerName: string
  dueAt: string
  status: FlagStatus
  /** Append-only status loop. */
  history: { at: string; by: string; status: FlagStatus; note: string }[]
  attachmentIds: string[]
  voiceId: string
  taskRef: string
  changeOrderRef: string
  geo: GeoStamp | null
}

export type ModelTier = 'rules' | 'fast' | 'reasoning'
export type HarnessId = 'worker' | 'site-boss' | 'super' | 'pm' | 'admin'

/** One role's AI pipeline. Loaded from src/config/harness/*.json, then versioned per tenant when edited. */
export interface HarnessConfig {
  id: HarnessId
  version: string
  role: string
  title: string
  purpose: string
  /** Distill narrows upstream changes for the field. Expand turns field captures into decisions. */
  direction: 'distill' | 'expand'
  languages: Lang[]
  cadences: { id: string; label: string; cron: string; enabled: boolean }[]
  sections: { id: string; label: string; enabled: boolean; limit: number }[]
  thresholds: Record<string, number>
  routing: Record<string, ModelTier>
  maxOutputTokens: number
  prompt: { system: string; task: string }
}

export interface HarnessVersion {
  at: string
  by: string
  note: string
  config: HarnessConfig
}

export interface BriefingLine {
  section: string
  tone: 'info' | 'good' | 'warn' | 'bad'
  text: string
  textEs: string
}

export interface Briefing {
  id: string
  harnessId: HarnessId
  harnessVersion: string
  cadence: string
  at: string
  title: string
  titleEs: string
  lines: BriefingLine[]
  engine: ModelTier
}

export type UsageKind = 'llm' | 'stt' | 'sms' | 'storage'

export interface UsageEvent {
  id: string
  at: string
  harnessId: string
  role: string
  kind: UsageKind
  provider: string
  model: string
  inputTokens: number
  cachedTokens: number
  outputTokens: number
  audioSeconds: number
  storageBytes: number
  messages: number
  costUsd: number
  /** What the call would cost through the API. The demo itself runs on local rules and spends nothing. */
  simulated: boolean
}

export interface SpendCaps {
  dailyUsd: number
  monthlyUsd: number
  softAlertPct: number
  hardAlertPct: number
}

export interface EconomicsInputs {
  seats: number
  priceMonthly: number
  workdays: number
  voiceMinPerSeatDay: number
  notesPerSeatDay: number
  photosPerSeatDay: number
  videoMinPerSeatMonth: number
  smsPerSeatDay: number
  claimsPerMonth: number
  briefingsPerSeatDay: number
  /** Share of LLM work the deterministic engine answers without a model call. */
  rulesPct: number
  /** Share of remaining calls sent to the reasoning tier. */
  reasoningPct: number
  cachePct: number
  retentionMonths: number
  hostingMonthly: number
  supportMonthly: number
  setupFee: number
  projectValue: number
  savingsPct: number
}

/** One record from the server, ready to fold into the workspace. Null means it is gone or no longer visible. */
export interface RemoteRow {
  collection: string
  id: string
  value: (Record<string, unknown> & { id: string }) | null
}

export interface OpsState {
  shifts: Shift[]
  locationPolicy: LocationPolicy
  flags: QualityFlag[]
  attachments: Attachment[]
  harness: Record<HarnessId, HarnessConfig>
  harnessHistory: HarnessVersion[]
  briefings: Briefing[]
  usage: UsageEvent[]
  spendCaps: SpendCaps
  economics: EconomicsInputs
  crews: Crew[]
  tasks: CrewTask[]
  gates: ReadinessGate[]
  haulTickets: HaulTicket[]
  voiceLog: VoiceRecord[]
  audit: AuditEvent[]
  /** Highest audit sequence acknowledged by the sync adapter. */
  syncedSeq: number
  notices: CrewNotice[]
  savings: SavingsEntry[]
  optimizer: OptimizerInputs
  jsaSigned: Record<string, string>
  actingEmployeeId: string
  workerLang: Lang
  /** Workday the sample schedule was last anchored to. Empty for real workspaces. */
  demoAnchor: string
}
