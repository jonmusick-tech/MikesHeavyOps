import { defaultEconomics, defaultCaps } from '../shared/lib/economics'
import { defaultLocationPolicy } from '../shared/lib/location'
import { defaultRbac } from '../shared/lib/rbac'
import type * as T from '../shared/types'
import type * as O from '../shared/typesOps'
import { addWorkdays, localDate } from '../time'
import type { Collection } from '../workspace/schemas'

export interface SeedUser extends T.UserAccount {
  employeeId: string
}

export interface SeedTenant {
  id: string
  name: string
  timezone: string
  users: SeedUser[]
  records: { collection: Collection; id: string; value: object }[]
}

/** Two invented companies. Ids match the browser demo where both have the same thing, so the app can be pointed at either. */
export function seedTenants(): SeedTenant[] {
  return [sonoran(), copperState()]
}

const TZ = 'America/Phoenix'
const cents = (rate: number) => Math.round(rate * 100) / 100

const user = (id: string, name: string, email: string, role: T.UserRole, title: string, employeeId = ''): SeedUser => ({ id, name, email, role, title, employeeId, active: true })
const person = (id: string, name: string, laborClassId: string, role: T.Employee['role'], lang: O.Lang, phone: string, extra: Partial<T.Employee> = {}): T.Employee => ({ id, name, laborClassId, role, active: true, lang, phone, weekHours: 44, daysStraight: 4, ...extra })
const pay = (id: string, code: string, name: string, baseRate: number, burdenPct: number): T.LaborClass => ({ id, code, name, baseRate, burdenPct })
const unit = (id: string, code: string, name: string, klass: string, own: number, op: number, assignedJobId: string | null, extra: Partial<T.Equipment> = {}): T.Equipment => ({
  id, code, name, makeModel: name, klass, hourMeter: 4200, mileMeter: 0, pmInterval: 250, lastPmHours: 4080, hourlyRate: own + op, status: 'Active', assignedJobId, preTrip: 'Pass', ownershipRate: own, operatingRate: op, ...extra,
})
const costCode = (id: string, code: string, description: string, unitName: string, budgetQty: number, budgetCost: number, budgetManhours: number, estProdRate: number): T.CostCode => ({
  id, code, description, unit: unitName, budgetQty, budgetCost, budgetManhours, estProdRate, estCrew: '',
  laborBudget: cents(budgetCost * 0.28), burdenBudget: cents(budgetCost * 0.1), equipOwnBudget: cents(budgetCost * 0.15), equipOpBudget: cents(budgetCost * 0.12), permMatBudget: cents(budgetCost * 0.3), constMatBudget: cents(budgetCost * 0.05), subBudget: 0, truckBudget: 0,
})
const task = (id: string, jobId: string, crewId: string, costCodeId: string, date: string, startHour: number, hours: number, title: string, titleEs: string, extra: Partial<O.CrewTask> = {}): O.CrewTask => ({
  id, jobId, crewId, costCodeId, date, startHour, hours, title, titleEs, zone: 'Main', target: `Finish in ${hours} hrs`, targetEs: `Terminar en ${hours} hrs`, status: 'ready', delayHrs: 0, delayReason: '', dependsOn: [], equipmentIds: [], weather: 'none', critical: false, ...extra,
})
const cardLine = (id: string, costCodeId: string, employeeId: string, laborClass: T.LaborClass, hours: number, equipment: T.Equipment, qtyInstalled: number): T.TimeCardLine => ({
  id, costCodeId, employeeId, laborClassId: laborClass.id, regularHrs: hours, otHrs: 0, dtHrs: 0, equipmentId: equipment.id, equipHrs: hours, qtyInstalled, laborRate: laborClass.baseRate, burdenPct: laborClass.burdenPct, equipRate: equipment.hourlyRate,
})

function optimizer(today: string, jobId: string, taskId: string): O.OptimizerInputs {
  return {
    takt: { taskId, taskType: 'trench', soil: 'caliche', lengthFt: 110, widthFt: 2.5, depthFt: 5, volumeBcy: 400, machineId: 'mini', bookedHours: 4, crewBurn: 81, downstreamBurn: 210, haulMiles: 1.5, trucks: 1, truckCy: 14, haulOff: false, swapCost: 650 },
    cut: { jobId, material: '8 in. SDR-35 PVC, 20 ft sticks', stocks: [{ id: 'st-20', length: 240, price: 168 }], remnants: [96, 62], kerf: 0.125, jointAllowance: 6, reusableMin: 36, pieces: [{ id: 'cp-1', label: 'MH-4 stub', length: 88, qty: 6 }, { id: 'cp-2', label: 'Lateral riser', length: 134, qty: 7 }] },
    pour: { taskId: '', date: addWorkdays(today, 1), startHour: 11, volumeCy: 34, costPerCy: 178, areaSf: 620, concreteTempF: 72, crewBurn: 132 },
    crewload: { jobId, slipHours: 24, crewSize: 5, baseRate: 31, burdenPct: 36, equipBurn: 147, otHoursPerDay: 2, weeklyHours: 50, floatDays: 1, ldPerDay: 1850, overheadPerDay: 1420, mobCost: 3200, supervisionPerDay: 620, resequencePct: 45, resequenceCost: 900 },
    fleet: { dieselPrice: 3.89, idleTargetPct: 20 },
  }
}

const settings = (company: T.CompanySettings, today: string, jobId: string, taskId: string, seats: number) => ({
  company, rbac: defaultRbac(), optimizer: optimizer(today, jobId, taskId), spendCaps: defaultCaps(), economics: defaultEconomics(seats), locationPolicy: defaultLocationPolicy(), enabledModules: {},
})

/** Settings for a company with no jobs yet. */
export function emptySettings(name: string, timezone: string): SeedTenant['records'] {
  const base = settings({ name, city: '', location: '', defaultOverheadPct: 8, defaultBondPct: 1, defaultTaxPct: 0, defaultProfitPct: 7, accent: '#e0a01a', initials: initialsOf(name), lat: 33.4484, lon: -112.074 }, localDate(timezone), '', '', 10)
  return Object.entries(base).map(([id, value]) => ({ collection: 'settings' as const, id, value }))
}

const initialsOf = (name: string) => name.split(/\s+/).filter((word) => /^[a-z]/i.test(word)).map((word) => word[0].toUpperCase()).slice(0, 2).join('') || 'CO'

function flatten(users: SeedUser[], data: Partial<Record<Exclude<Collection, 'settings' | 'users'>, { id: string }[]>>, config: Record<string, object>): SeedTenant['records'] {
  return [
    ...Object.entries(data).flatMap(([collection, rows]) => rows.map((value) => ({ collection: collection as Collection, id: value.id, value }))),
    ...users.map((value) => ({ collection: 'users' as const, id: value.id, value })),
    ...Object.entries(config).map(([id, value]) => ({ collection: 'settings' as const, id, value })),
  ]
}

function sonoran(): SeedTenant {
  const today = localDate(TZ)
  const day = (n: number) => addWorkdays(today, n)
  const foreman = pay('lc-fm', 'L-FM', 'Foreman', 42, 38)
  const operator = pay('lc-op', 'L-OP', 'Equipment Operator', 36, 36)
  const laborer = pay('lc-lab', 'L-LAB', 'Laborer', 24, 34)
  const big = unit('eq-336b', 'EX-336B', 'CAT 336 Excavator', 'Excavator', 85, 62, 'job-marana')
  const mini = unit('eq-305', 'MX-305', 'CAT 305 Mini Excavator', 'Mini Excavator', 38, 30, 'job-marana')
  const dozer = unit('eq-d6', 'DZ-D6', 'CAT D6 Dozer', 'Dozer', 72, 48, 'job-i10', { hourMeter: 6120, lastPmHours: 5850 })
  const users = [
    user('usr-owner', 'Avery Stone', 'avery@sonorancivil.example', 'Admin', 'Owner'),
    user('usr-pm', 'Priya Shah', 'priya@sonorancivil.example', 'Project Manager', 'Project Manager'),
    user('usr-supt', 'Rita Campos', 'rita@sonorancivil.example', 'Superintendent', 'Superintendent', 'emp-supt'),
    user('usr-fm', 'Marisol Vega', 'marisol@sonorancivil.example', 'Site Boss', 'Pipe Foreman', 'emp-marisol'),
    user('usr-wk', 'Mateo Delgado', 'mateo@sonorancivil.example', 'Day Worker', 'Pipe Laborer', 'emp-mateo'),
    user('usr-wk2', 'Ben Carter', 'ben@sonorancivil.example', 'Day Worker', 'Laborer', 'emp-lab2'),
  ]
  const site = (gate: string, lat: number, lon: number): O.JobSite => ({
    address: 'Grier Rd and Sandario Rd, Marana', gate, gateEs: gate, parking: 'East shoulder, inside the cones', parkingEs: 'Acotamiento este, dentro de los conos', superName: 'Rita Campos', superPhone: '520-555-0100', lat, lon, endDate: day(60), ldPerDay: 1850, overheadPerDay: 1420,
  })
  const jobs: T.Job[] = [
    { id: 'job-marana', number: 'J-0312', name: 'Marana Storm Drain Phase II', owner: 'Town of Marana', location: 'Marana, AZ', contractValue: 1_864_000, startDate: day(-40), status: 'Active', site: site('Gate 2', 32.4367, -111.2257), costCodes: [costCode('cc-mb-200', '200', '36 in. RCP storm drain', 'LF', 1860, 412_000, 5200, 12), costCode('cc-mb-400', '400', 'Headwalls', 'EA', 8, 96_000, 1400, 0.7)] },
    { id: 'job-i10', number: 'J-0418', name: 'I-10 Tangerine Interchange', owner: 'State DOT (sample)', location: 'Marana, AZ', contractValue: 8_420_000, startDate: day(-60), status: 'Active', site: site('Gate 1', 32.4246, -111.1538), costCodes: [costCode('cc-bi-300', '300', 'Roadway excavation', 'CY', 86_400, 604_000, 7400, 185)] },
  ]
  const yesterday = new Date(Date.now() - 20 * 3_600_000).toISOString()
  return {
    id: 'sonoran', name: 'Sonoran Civil Constructors', timezone: TZ, users,
    records: flatten(users, {
      laborClasses: [pay('lc-supt', 'L-SUPT', 'Superintendent', 58, 38), foreman, operator, laborer],
      employees: [
        person('emp-supt', 'Rita Campos', 'lc-supt', 'Superintendent', 'en', '520-555-0100'),
        person('emp-marisol', 'Marisol Vega', 'lc-fm', 'Foreman', 'es', '520-555-0104', { certs: [{ id: 'ct-1', name: 'Trench competent person', expires: day(5) }] }),
        person('emp-op2', 'Chris Nguyen', 'lc-op', 'Operator', 'en', '520-555-0113', { weekHours: 53, daysStraight: 7 }),
        person('emp-mateo', 'Mateo Delgado', 'lc-lab', 'Laborer', 'es', '520-555-0148'),
        person('emp-luis', 'Luis Herrera', 'lc-fm', 'Foreman', 'en', '520-555-0102'),
        person('emp-op1', 'Jake Morales', 'lc-op', 'Operator', 'en', '520-555-0110', { weekHours: 57, daysStraight: 11 }),
        person('emp-lab2', 'Ben Carter', 'lc-lab', 'Laborer', 'en', '520-555-0121'),
      ],
      crews: [
        { id: 'crew-pipe', code: 'PIPE-02', name: 'Pipe crew', nameEs: 'Cuadrilla de tubería', foremanId: 'emp-marisol', memberIds: ['emp-op2', 'emp-mateo'], color: '#1f6fb2' } as O.Crew,
        { id: 'crew-exc', code: 'EXC-01', name: 'Earthwork crew', nameEs: 'Cuadrilla de excavación', foremanId: 'emp-luis', memberIds: ['emp-op1', 'emp-lab2'], color: '#b86e00' } as O.Crew,
      ],
      equipment: [big, mini, dozer],
      equipmentClasses: [{ id: 'ec-336', code: 'E-336', name: 'CAT 336 Excavator', klass: 'Excavator', ownershipRate: 85, operatingRate: 62 }] as T.EquipmentClassRate[],
      materials: [{ id: 'mat-rcp36', code: 'M-RCP36', description: '36" Class III RCP', unit: 'LF', unitCost: 92, kind: 'Permanent Material' }] as T.MaterialRate[],
      subcontractors: [{ id: 'sub-mot', code: 'S-MOT', name: 'Temporary traffic control', unit: 'LS', unitCost: 186_000 }] as T.SubcontractorRate[],
      jobs,
      tasks: [
        task('tk-lat5', 'job-marana', 'crew-pipe', 'cc-mb-200', today, 6, 4, 'Trench lateral 5, Sta 14+10', 'Zanja lateral 5, Est. 14+10', { equipmentIds: ['eq-305'], weather: 'trench', critical: true, target: 'Open 110 feet of trench, 5 feet deep. Box goes in before anyone does', targetEs: 'Abrir 110 pies de zanja, 5 pies de hondo. La caja entra antes que nadie' }),
        task('tk-lay5', 'job-marana', 'crew-pipe', 'cc-mb-200', today, 10, 3, 'Lay 8 in. pipe, lateral 5', 'Tender tubería de 8 pulg., lateral 5', { dependsOn: ['tk-lat5'] }),
        task('tk-rcp1', 'job-marana', 'crew-pipe', 'cc-mb-200', day(4), 6, 9, 'Install 36 in. RCP, Sta 15+00 to 16+20', 'Instalar RCP de 36 pulg., Est. 15+00 a 16+20', { equipmentIds: ['eq-336b'], weather: 'trench', critical: true }),
        task('tk-cut1', 'job-i10', 'crew-exc', 'cc-bi-300', today, 6, 9, 'Cut and haul, Sta 214 to 218', 'Corte y acarreo, Est. 214 a 218', { equipmentIds: ['eq-d6'], weather: 'earthwork' }),
        task('tk-cut3', 'job-i10', 'crew-exc', 'cc-bi-300', day(5), 6, 28, 'Cut and haul, Sta 222 to 232', 'Corte y acarreo, Est. 222 a 232', { equipmentIds: ['eq-d6'], weather: 'earthwork' }),
      ],
      gates: [{ id: 'gt-3', jobId: 'job-marana', taskIds: ['tk-rcp1'], kind: 'delivery', title: '36 in. RCP, 240 LF', ref: 'PO 4471', needBy: day(4), leadDays: 4, status: 'open', rainSensitive: false, exposure: 14_200, contact: 'Pipe supplier' } as O.ReadinessGate],
      timecards: [
        { id: 'tc-m-1', jobId: 'job-marana', date: day(-2), foreman: 'Marisol Vega', weather: 'Clear, 63F', shift: 'Day', diary: 'Laid 48 feet of 36 in. RCP.', crewSize: 3, laborRate: 0, burdenPct: 0, equipRate: 0, lines: [cardLine('tl-m-1', 'cc-mb-200', 'emp-op2', operator, 10, big, 48), cardLine('tl-m-2', 'cc-mb-200', 'emp-mateo', laborer, 10, { ...big, id: '', hourlyRate: 0 }, 0)] } as T.TimeCard,
      ],
      changeOrders: [{ id: 'co-1', jobId: 'job-marana', number: 'PCO-01', title: 'Unmarked duct bank at Sta 14+10', costCodeId: 'cc-mb-200', amount: 18_400, status: 'Submitted', tm: true, notes: 'Waiting on the owner.' } as T.ChangeOrder],
      estimates: [{ id: 'est-avra', number: 'EST-1180', name: 'Avra Valley 12 in. Water Main', owner: 'Sample Water District', location: 'Avra Valley, AZ', bidDate: day(12), status: 'Bidding', bondPct: 1, overheadPct: 8, taxPct: 5.6, profitPct: 8, indirects: 68_000, balanced: true, competitors: [], bidItems: [] } as T.Estimate],
      haulTickets: [{ id: 'ht-3', jobId: 'job-marana', date: day(-1), material: 'Bedding gravel', supplier: 'Sample Quarry', invoicedLoads: 9, scaleLoads: 8, invoicedTons: 207, scaleTons: 182, unitPrice: 18.4, status: 'open' } as O.HaulTicket],
      savings: [{ id: 'sv-1', key: 'takt:lateral-4', module: 'takt', jobId: 'job-marana', title: 'Lateral 4: 336 in place of the mini', amount: 1840, at: yesterday, detail: 'Dug in 2.5 hrs instead of a projected 9' } as O.SavingsEntry],
      safety: [{ id: 'sf-1', jobId: 'job-marana', date: day(-1), kind: 'Near Miss', status: 'Open', topic: 'Spoil pile too close to trench', foreman: 'Marisol Vega', crewSigned: 3, crewSize: 3, attendees: ['Marisol Vega', 'Chris Nguyen', 'Mateo Delgado'], hazards: 'Surcharge at trench edge', notes: 'Moved back to 4 feet.', severity: 'Medium' } as T.SafetyRecord],
      flags: [{ id: 'fg-1', number: 'Q-101', at: yesterday, jobId: 'job-i10', taskId: 'tk-cut1', kind: 'defect', severity: 'medium', title: 'Soft spot at Sta 219', detail: 'Pumping under the loader.', reporterId: 'emp-op1', reportedBy: 'Jake Morales', reportedRole: 'Day Worker', ownerRole: 'Site Boss', ownerName: 'Luis Herrera', dueAt: new Date(Date.now() + 6 * 3_600_000).toISOString(), status: 'new', history: [{ at: yesterday, by: 'Jake Morales', status: 'new', note: '' }], attachmentIds: [], voiceId: '', taskRef: '', changeOrderRef: '', geo: null } as O.QualityFlag],
    }, settings({ name: 'Sonoran Civil Constructors', city: 'Tucson, AZ', location: 'Tucson, AZ', defaultOverheadPct: 8, defaultBondPct: 1, defaultTaxPct: 0, defaultProfitPct: 7, accent: '#e0a01a', initials: 'SC', lat: 32.4367, lon: -111.2257 }, today, 'job-marana', 'tk-lat5', 24)),
  }
}

function copperState(): SeedTenant {
  const today = localDate(TZ)
  const day = (n: number) => addWorkdays(today, n)
  const operator = pay('lc-op', 'L-OP', 'Equipment Operator', 33, 35)
  const ex = unit('cq-320', 'EX-320', 'CAT 320 Excavator', 'Excavator', 72, 56, 'job-flo')
  const users = [
    user('usr-owner', 'Noel Ibarra', 'noel@copperstate.example', 'Admin', 'Owner'),
    user('usr-pm', 'Gwen Tully', 'gwen@copperstate.example', 'Project Manager', 'Project Manager'),
    user('usr-supt', 'Dana Kessler', 'dana@copperstate.example', 'Superintendent', 'Superintendent', 'cs-dana'),
    user('usr-fm', 'Ramón Valdez', 'ramon@copperstate.example', 'Site Boss', 'Utility Foreman', 'cs-ramon'),
    user('usr-wk', 'Hugo Beltrán', 'hugo@copperstate.example', 'Day Worker', 'Laborer', 'cs-hugo'),
  ]
  return {
    id: 'copperstate', name: 'Copper State Utility & Earthwork', timezone: TZ, users,
    records: flatten(users, {
      laborClasses: [pay('lc-supt', 'L-SUPT', 'Superintendent', 52, 36), pay('lc-fm', 'L-FM', 'Foreman', 38, 36), operator, pay('lc-lab', 'L-LAB', 'Laborer', 22, 33)],
      employees: [
        person('cs-dana', 'Dana Kessler', 'lc-supt', 'Superintendent', 'en', '520-555-0170'),
        person('cs-ramon', 'Ramón Valdez', 'lc-fm', 'Foreman', 'es', '520-555-0171'),
        person('cs-eli', 'Eli Navarro', 'lc-op', 'Operator', 'en', '520-555-0173'),
        person('cs-hugo', 'Hugo Beltrán', 'lc-lab', 'Laborer', 'es', '520-555-0176'),
      ],
      crews: [{ id: 'crew-utl', code: 'UTL-01', name: 'Utility crew', nameEs: 'Cuadrilla de servicios', foremanId: 'cs-ramon', memberIds: ['cs-eli', 'cs-hugo'], color: '#35b5a6' } as O.Crew],
      equipment: [ex],
      jobs: [{ id: 'job-flo', number: 'J-2207', name: 'Florence Blvd Sewer Replacement', owner: 'Sample City Utilities', location: 'Casa Grande, AZ', contractValue: 742_000, startDate: day(-30), status: 'Active', costCodes: [costCode('cc-fb-100', '100', '8 in. sewer main', 'LF', 4200, 268_000, 1900, 24)] } as T.Job],
      tasks: [
        task('tk-main1', 'job-flo', 'crew-utl', 'cc-fb-100', today, 6, 8, 'Sewer main, MH-3 to MH-4', 'Drenaje principal, MH-3 a MH-4', { equipmentIds: ['cq-320'], weather: 'trench', critical: true }),
        task('tk-main2', 'job-flo', 'crew-utl', 'cc-fb-100', day(1), 6, 8, 'Sewer main, MH-4 to MH-5', 'Drenaje principal, MH-4 a MH-5', { equipmentIds: ['cq-320'], weather: 'trench', dependsOn: ['tk-main1'] }),
      ],
      timecards: [{ id: 'tc-f-1', jobId: 'job-flo', date: day(-1), foreman: 'Ramón Valdez', weather: 'Clear, 60F', shift: 'Day', diary: 'Laid 210 feet.', crewSize: 3, laborRate: 0, burdenPct: 0, equipRate: 0, lines: [cardLine('tl-f-1', 'cc-fb-100', 'cs-eli', operator, 9, ex, 210)] } as T.TimeCard],
    }, settings({ name: 'Copper State Utility & Earthwork', city: 'Casa Grande, AZ', location: 'Casa Grande, AZ', defaultOverheadPct: 9, defaultBondPct: 1.2, defaultTaxPct: 0, defaultProfitPct: 8, accent: '#35b5a6', initials: 'CU', lat: 32.8795, lon: -111.7574 }, today, 'job-flo', 'tk-main1', 12)),
  }
}
