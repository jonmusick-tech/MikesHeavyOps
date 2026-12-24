import { z } from 'zod'
import type * as T from '../shared/types'
import type * as O from '../shared/typesOps'
import { ALL_CAPABILITIES } from '../shared/lib/rbac'
import { USER_ROLES } from '../shared/types'

/**
 * One strict schema per collection. An unknown field is an error, not something to store quietly: a new money field
 * that no masking rule knows about would otherwise reach every role. The checks at the bottom fail the typecheck when
 * the shared types and these schemas drift apart.
 */
export const ID = z.string().regex(/^[\w.:@+-]{1,120}$/, 'is not a valid id')
const ref = z.union([z.literal(''), ID])
const refs = z.array(ID).max(500)
const short = z.string().max(300)
const long = z.string().max(20_000)
const n = z.number().min(-1e12).max(1e12)
const pos = z.number().min(0).max(1e12)
const pct = z.number().min(-100).max(1000)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'must be YYYY-MM-DD')
const dayOrBlank = z.union([z.literal(''), day])
const at = z.iso.datetime({ offset: true })
const hour = z.number().min(0).max(24)
const lang = z.enum(['en', 'es'])
const rows = <S extends z.ZodType>(item: S, max = 500) => z.array(item).max(max)

export const geoSchema = z.strictObject({
  latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracyM: z.number().min(0).max(100_000), capturedAt: at, source: z.enum(['device', 'sample']),
})
const geo = geoSchema.nullable()

const cert = z.strictObject({ id: ID, name: short, expires: day })
const costCode = z.strictObject({
  id: ID, code: short, description: short, unit: short, budgetQty: n, budgetCost: n, budgetManhours: n, estProdRate: n, estCrew: short,
  laborBudget: n, burdenBudget: n, equipOwnBudget: n, equipOpBudget: n, permMatBudget: n, constMatBudget: n, subBudget: n, truckBudget: n,
})
const site = z.strictObject({
  address: short, gate: short, gateEs: short, parking: short, parkingEs: short, superName: short, superPhone: short,
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), endDate: dayOrBlank, ldPerDay: pos, overheadPerDay: pos,
})
const job = z.strictObject({
  id: ID, number: short, name: short, owner: short, location: short, contractValue: n, startDate: dayOrBlank, status: z.enum(['Active', 'Closeout']),
  costCodes: rows(costCode, 1000), sourceEstimateId: ref.optional(), site: site.optional(),
})

const resource = z.strictObject({
  id: ID, code: short, description: short, kind: z.enum(['Labor', 'Equipment', 'Permanent Material', 'Construction Material', 'Subcontract', 'Trucking']),
  qty: n, unit: short, unitCost: n, burdenPct: pct, ownershipRate: n, operatingRate: n, crewTied: z.boolean(), rateBookId: ref.optional(),
})
const activity = z.strictObject({
  id: ID, code: short, description: short, quantity: n, unit: short, calendarHrs: n, shiftHrs: n, prodMode: z.enum(['UH', 'US', 'UD']), prodRate: n,
  crewCode: short, crewHours: n, crewSize: n, productivity: n, crewComplement: short, resources: rows(resource),
})
const bidItem = z.strictObject({ id: ID, number: short, description: short, quantity: n, unit: short, activities: rows(activity), unbalancedUnitPrice: n.nullable() })
const estimate = z.strictObject({
  id: ID, number: short, name: short, owner: short, location: short, bidDate: dayOrBlank, status: z.enum(['Bidding', 'Submitted', 'Won', 'Lost']),
  bondPct: pct, overheadPct: pct, taxPct: pct, profitPct: pct, indirects: n, balanced: z.boolean(),
  competitors: rows(z.strictObject({ name: short, amount: n }), 100), bidItems: rows(bidItem), convertedJobId: ref.optional(),
})

const task = z.strictObject({
  id: ID, jobId: ref, title: short, titleEs: short, target: z.string().max(1000), targetEs: z.string().max(1000), crewId: ref, zone: short, costCodeId: ref,
  date: day, startHour: hour, hours: z.number().min(0).max(5000), status: z.enum(['ready', 'in-progress', 'paused', 'blocked', 'delayed', 'done']),
  delayHrs: z.number().min(0).max(5000), delayReason: z.string().max(1000), dependsOn: refs, equipmentIds: refs,
  weather: z.enum(['none', 'concrete', 'asphalt', 'trench', 'coating', 'earthwork']), critical: z.boolean(), startedAt: at.optional(), finishedAt: at.optional(),
})
const gate = z.strictObject({
  id: ID, jobId: ref, taskIds: refs, kind: z.enum(['locate', 'permit', 'traffic', 'inspection', 'delivery', 'subcontractor']), title: short, ref: short,
  needBy: day, expires: dayOrBlank.optional(), leadDays: z.number().min(0).max(3650), status: z.enum(['open', 'confirmed']), rainSensitive: z.boolean(), exposure: n, contact: short,
})
const crew = z.strictObject({ id: ID, code: short, name: short, nameEs: short, foremanId: ref, memberIds: refs, color: z.string().max(40) })

const hours = z.number().min(0).max(1000)
const timecard = z.strictObject({
  id: ID, jobId: ID, date: day, foreman: short, weather: short, shift: z.enum(['Day', 'Night']), diary: long, crewSize: pos, laborRate: pos, burdenPct: pct, equipRate: pos,
  lines: rows(z.strictObject({
    id: ID, costCodeId: ref, employeeId: ref, laborClassId: ref, regularHrs: hours, otHrs: hours, dtHrs: hours, equipmentId: ref, equipHrs: hours, qtyInstalled: n,
    laborRate: pos, burdenPct: pct, equipRate: pos,
  })),
})
const fieldNote = z.strictObject({ id: ID, jobId: ref, date: day, author: short, weather: short, notes: long })
const tmTicket = z.strictObject({
  id: ID, jobId: ref, number: short, date: day, title: short, costCodeId: ref, status: z.enum(['Draft', 'Submitted', 'Approved']), notes: long,
  labor: rows(z.strictObject({ id: ID, employeeId: ref, description: short, hours: n, rate: n })),
  equipment: rows(z.strictObject({ id: ID, equipmentId: ref, description: short, hours: n, rate: n })),
  materials: rows(z.strictObject({ id: ID, materialId: ref, description: short, qty: n, unit: short, unitCost: n })),
})
const changeOrder = z.strictObject({
  id: ID, jobId: ref, number: short, title: short, costCodeId: ref, amount: n, status: z.enum(['Draft', 'Submitted', 'Approved']), tm: z.boolean(), notes: long, voiceId: ref.optional(),
})
const dispatch = z.strictObject({
  id: ID, date: day, day: short, shift: z.enum(['Day', 'Night']), jobId: ref, kind: z.enum(['foreman', 'crew', 'equipment']), resourceId: ref, resourceName: short,
})
const equipment = z.strictObject({
  id: ID, code: short, name: short, makeModel: short, klass: short, hourMeter: pos, mileMeter: pos, pmInterval: pos, lastPmHours: pos, hourlyRate: pos,
  status: z.enum(['Active', 'Down', 'PM Due', 'Retired']), assignedJobId: ref.nullable(), preTrip: z.enum(['Pass', 'Fail', 'Due']), ownershipRate: pos, operatingRate: pos,
})
const workOrder = z.strictObject({
  id: ID, equipmentId: ref, number: short, description: z.string().max(2000), priority: z.enum(['Low', 'Normal', 'High', 'Critical']), status: z.enum(['Open', 'In Progress', 'Closed']),
  opened: dayOrBlank, hours: pos, partsCost: pos, laborCost: pos, isPm: z.boolean(),
})
const safety = z.strictObject({
  id: ID, jobId: ref, date: day, kind: z.enum(['JHA', 'Toolbox Talk', 'Inspection', 'Incident', 'Near Miss']), status: z.enum(['Open', 'Closed']), topic: short, foreman: short,
  crewSigned: pos, crewSize: pos, attendees: rows(short), hazards: long, notes: long, equipmentId: ref.optional(),
  inspectionItems: rows(z.strictObject({ id: ID, label: short, pass: z.boolean(), notes: z.string().max(2000) })).optional(), workOrderId: ref.optional(),
  severity: z.enum(['Low', 'Medium', 'High']).optional(),
})
const haulTicket = z.strictObject({
  id: ID, jobId: ref, date: day, material: short, supplier: short, invoicedLoads: pos, scaleLoads: pos, invoicedTons: pos, scaleTons: pos, unitPrice: pos,
  status: z.enum(['open', 'disputed', 'matched']),
})

const DISTILLED_KINDS = [
  'task-update', 'hours', 'absence', 'equipment-status', 'equipment-assign', 'material-installed', 'material-need', 'delay', 'change-order', 'safety',
  'diary', 'add-equipment', 'add-employee', 'create-job', 'create-task',
] as const
const fieldValues = z.record(z.string().min(1).max(40), z.union([z.string().max(20_000), n]))
export const transcriptFlagSchema = z.strictObject({
  id: ID, kind: z.enum(['number', 'unit', 'meridiem', 'homophone', 'glossary', 'name', 'equipment', 'task']), heard: short, start: pos, end: pos, suggestion: short,
  reason: z.string().max(500), confidence: z.number().min(0).max(1), confirm: z.boolean(),
  options: rows(z.strictObject({ label: short, value: z.union([short, n]) }), 20), links: rows(z.strictObject({ fieldId: ID, key: z.string().max(40) }), 50),
})
export const distilledFieldSchema = z.strictObject({ id: ID, kind: z.enum(DISTILLED_KINDS), confidence: z.number().min(0).max(1), values: fieldValues })
export const fieldValuesSchema = fieldValues
const voice = z.strictObject({
  id: ID, rawTranscript: long, detectedLang: z.enum(['en', 'es', 'mixed']), pairedEnglish: long, pairedSpanish: long, pairedSource: z.enum(['demo-script', 'glossary', 'cloud']),
  timestampIso: at, authorId: ref, authorName: short, authorRole: short, jobId: ref, taskId: ref, noiseScore: z.number().min(0).max(1), engine: short, audioSeconds: pos,
  attachmentIds: refs, geo, flags: rows(transcriptFlagSchema), distilledFields: rows(distilledFieldSchema),
  resolutions: rows(z.strictObject({ at, by: short, flagId: ID, value: z.union([z.string().max(2000), n]) })),
  decisions: rows(z.strictObject({ at, by: short, fieldId: ID, status: z.enum(['accepted', 'edited', 'dismissed']), values: fieldValues, ref: short.optional() })),
})
const flagStatus = z.enum(['new', 'acknowledged', 'in-progress', 'fixed', 'verified'])
const flag = z.strictObject({
  id: ID, number: short, at, jobId: ref, taskId: ref, kind: z.enum(['safety', 'spec', 'defect', 'rework']), severity: z.enum(['low', 'medium', 'high', 'stop-work']), title: short,
  detail: z.string().max(5000), reporterId: ref, reportedBy: short, reportedRole: short, ownerRole: short, ownerName: short, dueAt: z.union([z.literal(''), at, day]), status: flagStatus,
  history: rows(z.strictObject({ at, by: short, status: flagStatus, note: z.string().max(2000) }), 1000).min(1), attachmentIds: refs, voiceId: ref, taskRef: short, changeOrderRef: short, geo,
})
export const evidenceLinksSchema = z.strictObject({ jobId: ref.optional(), taskId: ref.optional(), voiceId: ref.optional(), flagId: ref.optional() })
const attachment = z.strictObject({
  id: ID, name: short, mime: z.string().max(120), bytes: pos, kind: z.enum(['photo', 'video', 'pdf', 'plan', 'file']), sha256: z.string().regex(/^[0-9a-f]{64}$/).nullable(), capturedAt: at,
  addedBy: short, addedRole: short, links: evidenceLinksSchema, thumb: z.string().max(200_000).regex(/^(data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]*)?$/, 'must be an image data URL'),
  storage: z.enum(['device', 'session', 'remote']), geo,
})
const saving = z.strictObject({
  id: ID, key: short, module: z.enum(['takt', 'cutstock', 'weather', 'crewload', 'fleet', 'risk']), jobId: ref, title: short, amount: n, at, detail: z.string().max(2000),
})
const notice = z.strictObject({ id: ID, at, date: day, employeeId: ref, lang, channel: z.enum(['preview', 'sms-link']), body: z.string().max(2000) })
const employee = z.strictObject({
  id: ID, name: short.min(1), laborClassId: ref, role: z.enum(['Foreman', 'Operator', 'Laborer', 'Driver', 'Superintendent', 'Other']), active: z.boolean(), lang: lang.optional(),
  phone: z.string().max(40).optional(), certs: rows(cert, 100).optional(), weekHours: z.number().min(0).max(168).optional(), daysStraight: z.number().min(0).max(366).optional(),
})
const laborClass = z.strictObject({ id: ID, code: short, name: short, baseRate: pos, burdenPct: pct })
const equipmentClass = z.strictObject({ id: ID, code: short, name: short, klass: short, ownershipRate: pos, operatingRate: pos })
const material = z.strictObject({ id: ID, code: short, description: short, unit: short, unitCost: pos, kind: z.enum(['Permanent Material', 'Construction Material', 'Trucking']) })
const subcontractor = z.strictObject({ id: ID, code: short, name: short, unit: short, unitCost: pos })
const meterReading = z.strictObject({ id: ID, equipmentId: ref, date: day, hours: pos, miles: pos, notes: z.string().max(2000) })
const fuelEntry = z.strictObject({ id: ID, equipmentId: ref, date: day, gallons: pos, cost: pos, meterHours: pos, notes: z.string().max(2000) })
/** employeeId links the login to a person on the crew list. The browser type does not have it yet, so it is optional. */
const user = z.strictObject({
  id: ID, name: short.min(1), email: z.union([z.literal(''), z.email().max(254)]), role: z.enum(USER_ROLES), active: z.boolean(), title: short, employeeId: ref.optional(),
})

export const taktSchema = z.strictObject({
  taskId: ref, taskType: z.enum(['trench', 'mass-ex', 'grading', 'backfill', 'haul']), soil: z.enum(['sand', 'clay', 'caliche', 'rock', 'wet']),
  lengthFt: z.number().min(0).max(1e6), widthFt: z.number().min(0).max(1e4), depthFt: z.number().min(0).max(500), volumeBcy: z.number().min(0).max(1e8), machineId: z.string().max(40),
  bookedHours: z.number().min(0).max(1e5), crewBurn: pos, downstreamBurn: pos, haulMiles: z.number().min(0).max(1000), trucks: z.number().min(0).max(500), truckCy: z.number().min(0.1).max(200),
  haulOff: z.boolean(), swapCost: pos,
})
const inches = z.number().min(0).max(24_000)
export const cutSchema = z.strictObject({
  jobId: ref, material: short, stocks: rows(z.strictObject({ id: ID, length: inches, price: pos }), 20), remnants: z.array(inches).max(500), kerf: z.number().min(0).max(12),
  jointAllowance: z.number().min(0).max(120), reusableMin: inches, pieces: rows(z.strictObject({ id: ID, label: short, length: inches, qty: z.number().min(0).max(10_000) }), 200),
})
export const crewLoadSchema = z.strictObject({
  jobId: ref, slipHours: z.number().min(0).max(1e4), crewSize: z.number().min(0).max(1000), baseRate: pos, burdenPct: pct, equipBurn: pos, otHoursPerDay: z.number().min(0).max(14),
  weeklyHours: z.number().min(0).max(168), floatDays: z.number().min(0).max(3650), ldPerDay: pos, overheadPerDay: pos, mobCost: pos, supervisionPerDay: pos,
  resequencePct: z.number().min(0).max(100), resequenceCost: pos,
})
const pour = z.strictObject({
  taskId: ref, date: dayOrBlank, startHour: hour, volumeCy: pos, costPerCy: pos, areaSf: pos, concreteTempF: z.number().min(-50).max(250), crewBurn: pos,
})
const optimizer = z.strictObject({ takt: taktSchema, cut: cutSchema, pour, crewload: crewLoadSchema, fleet: z.strictObject({ dieselPrice: pos, idleTargetPct: z.number().min(0).max(100) }) })

const company = z.strictObject({
  name: short.min(1), city: short, location: short, defaultOverheadPct: pct, defaultBondPct: pct, defaultTaxPct: pct, defaultProfitPct: pct, accent: z.string().max(40), initials: z.string().max(10),
  lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180),
})
const caps = z.array(z.enum(ALL_CAPABILITIES as [O.Capability, ...O.Capability[]])).max(100)
const rbac = z.strictObject({ 'Day Worker': caps, 'Site Boss': caps, Superintendent: caps, 'Project Manager': caps, Admin: caps })
export const spendCapsSchema = z
  .strictObject({ dailyUsd: z.number().min(0).max(100_000), monthlyUsd: z.number().min(0).max(1_000_000), softAlertPct: z.number().min(1).max(100), hardAlertPct: z.number().min(1).max(100) })
  .refine((value) => value.softAlertPct <= value.hardAlertPct, { message: 'softAlertPct must not be above hardAlertPct' })
const economics = z.strictObject({
  seats: pos, priceMonthly: pos, workdays: pos, voiceMinPerSeatDay: pos, notesPerSeatDay: pos, photosPerSeatDay: pos, videoMinPerSeatMonth: pos, smsPerSeatDay: pos, claimsPerMonth: pos,
  briefingsPerSeatDay: pos, rulesPct: pct, reasoningPct: pct, cachePct: pct, retentionMonths: pos, hostingMonthly: pos, supportMonthly: pos, setupFee: pos, projectValue: pos, savingsPct: pct,
})

export const SCHEMAS = {
  jobs: job, estimates: estimate, tasks: task, gates: gate, crews: crew, timecards: timecard, fieldNotes: fieldNote, tmTickets: tmTicket, changeOrders: changeOrder, dispatch,
  equipment, workOrders: workOrder, safety, haulTickets: haulTicket, voiceLog: voice, flags: flag, attachments: attachment, savings: saving, notices: notice, employees: employee,
  laborClasses: laborClass, equipmentClasses: equipmentClass, materials: material, subcontractors: subcontractor, meterReadings: meterReading, fuelEntries: fuelEntry, users: user,
} as const

export const locationPolicySchema = z.strictObject({
  mode: z.enum(['geofence-ping', 'active-breadcrumbs', 'fleet-only']), geofenceRadiusM: z.number().min(25).max(10_000), breadcrumbMinutes: z.number().min(1).max(240),
  retentionDays: z.number().int().min(1).max(1095),
})

export const SETTINGS = { locationPolicy: locationPolicySchema, company, rbac, optimizer, spendCaps: spendCapsSchema, economics, enabledModules: z.record(z.string().max(60), z.boolean()) } as const

export type Collection = keyof typeof SCHEMAS | 'settings'
export const COLLECTIONS = [...(Object.keys(SCHEMAS) as (keyof typeof SCHEMAS)[]), 'settings'] as unknown as [Collection, ...Collection[]]

export type RecordValue = Record<string, unknown>

export function schemaFor(collection: Collection, id: string): z.ZodType | null {
  if (collection === 'settings') return Object.hasOwn(SETTINGS, id) ? SETTINGS[id as keyof typeof SETTINGS] : null
  return SCHEMAS[collection]
}

// Drift checks: same keys and mutually assignable, nested objects included.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? ([keyof A] extends [keyof B] ? ([keyof B] extends [keyof A] ? true : false) : false) : false) : false
type Is<S extends z.ZodType, X> = Same<z.output<S>, X>
type Each<X extends true[]> = X
export type SchemaDrift = Each<[
  Is<typeof job, T.Job>, Is<typeof costCode, T.CostCode>, Is<typeof site, O.JobSite>, Is<typeof estimate, T.Estimate>, Is<typeof bidItem, T.BidItem>, Is<typeof activity, T.Activity>,
  Is<typeof resource, T.Resource>, Is<typeof task, O.CrewTask>, Is<typeof gate, O.ReadinessGate>, Is<typeof crew, O.Crew>, Is<typeof timecard, T.TimeCard>,
  Is<(typeof timecard)['shape']['lines']['element'], T.TimeCardLine>, Is<typeof fieldNote, T.FieldNote>, Is<typeof tmTicket, T.TmTicket>, Is<typeof changeOrder, T.ChangeOrder>,
  Is<typeof dispatch, T.DispatchAssignment>, Is<typeof equipment, T.Equipment>, Is<typeof workOrder, T.WorkOrder>, Is<typeof safety, T.SafetyRecord>, Is<typeof haulTicket, O.HaulTicket>,
  Is<typeof voice, O.VoiceRecord>, Is<typeof transcriptFlagSchema, O.TranscriptFlag>, Is<typeof distilledFieldSchema, O.DistilledField>, Is<typeof flag, O.QualityFlag>,
  Is<typeof attachment, O.Attachment>, Is<typeof evidenceLinksSchema, O.EvidenceLinks>, Is<typeof saving, O.SavingsEntry>, Is<typeof notice, O.CrewNotice>, Is<typeof employee, T.Employee>,
  Is<typeof laborClass, T.LaborClass>, Is<typeof equipmentClass, T.EquipmentClassRate>, Is<typeof material, T.MaterialRate>, Is<typeof subcontractor, T.SubcontractorRate>,
  Is<typeof meterReading, T.MeterReading>, Is<typeof fuelEntry, T.FuelEntry>, Is<typeof optimizer, O.OptimizerInputs>, Is<typeof taktSchema, O.TaktInputs>, Is<typeof cutSchema, O.CutInputs>,
  Is<typeof crewLoadSchema, O.CrewLoadInputs>, Is<typeof company, T.CompanySettings>, Is<typeof spendCapsSchema, O.SpendCaps>, Is<typeof locationPolicySchema, O.LocationPolicy>, Is<typeof geoSchema, O.GeoStamp>, Is<typeof economics, O.EconomicsInputs>,
  Is<z.ZodType<Omit<z.output<typeof user>, 'employeeId'>>, Omit<T.UserAccount, 'employeeId'>>,
]>
