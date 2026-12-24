import { estimateTotals } from '../lib/calc'
import { addWorkdays, startOfWeek, addDays, weekdayLabel, workdayToday } from '../lib/format'
import { defaultRbac } from '../lib/rbac'
import { defaultEnabledModules } from '../modules/registry'
import type { AppState, DispatchAssignment, Equipment, Estimate, RateBook, TimeCard } from '../types'
import { SCHEMA_VERSION } from '../types'
import { defaultAiSettings, defaultCompany } from './defaults'
import { activity, equip, item, jobFromEstimate, labor, line, res } from './seed'
import { defaultEconomics } from '../lib/economics'
import { cert, emptyOps, seedFlags, seedGates, seedTasks, seedUsage, seedVoice } from './seedOps'

function rateBook(anchor: string): RateBook {
  return {
    laborClasses: [
      { id: 'lc-supt', code: 'L-SUPT', name: 'Superintendent', baseRate: 52, burdenPct: 36 },
      { id: 'lc-fm', code: 'L-FM', name: 'Foreman', baseRate: 38, burdenPct: 36 },
      { id: 'lc-op', code: 'L-OP', name: 'Equipment Operator', baseRate: 33, burdenPct: 35 },
      { id: 'lc-pl', code: 'L-PL', name: 'Pipe Layer', baseRate: 27, burdenPct: 34 },
      { id: 'lc-lab', code: 'L-LAB', name: 'Laborer', baseRate: 22, burdenPct: 33 },
      { id: 'lc-td', code: 'L-TD', name: 'Truck Driver', baseRate: 25, burdenPct: 33 },
    ],
    employees: [
      { id: 'cs-dana', name: 'Dana Kessler', laborClassId: 'lc-supt', role: 'Superintendent', active: true, lang: 'en', phone: '520-555-0170', weekHours: 50, daysStraight: 6 },
      { id: 'cs-ramon', name: 'Ramón Valdez', laborClassId: 'lc-fm', role: 'Foreman', active: true, lang: 'es', phone: '520-555-0171', weekHours: 51, daysStraight: 6, certs: [cert('cc-1', 'Trench competent person', anchor, 41)] },
      { id: 'cs-kurt', name: 'Kurt Jensen', laborClassId: 'lc-fm', role: 'Foreman', active: true, lang: 'en', phone: '520-555-0172', weekHours: 45, daysStraight: 5 },
      { id: 'cs-eli', name: 'Eli Navarro', laborClassId: 'lc-op', role: 'Operator', active: true, lang: 'en', phone: '520-555-0173', weekHours: 55, daysStraight: 9, certs: [cert('cc-2', 'CDL medical card', anchor, 6)] },
      { id: 'cs-wade', name: 'Wade Cooper', laborClassId: 'lc-op', role: 'Operator', active: true, lang: 'en', phone: '520-555-0174', weekHours: 44, daysStraight: 5 },
      { id: 'cs-ines', name: 'Inés Robles', laborClassId: 'lc-pl', role: 'Laborer', active: true, lang: 'es', phone: '520-555-0175', weekHours: 43, daysStraight: 5 },
      { id: 'cs-hugo', name: 'Hugo Beltrán', laborClassId: 'lc-lab', role: 'Laborer', active: true, lang: 'es', phone: '520-555-0176', weekHours: 43, daysStraight: 5 },
      { id: 'cs-tj', name: 'TJ Morrow', laborClassId: 'lc-lab', role: 'Laborer', active: true, lang: 'en', phone: '520-555-0177', weekHours: 40, daysStraight: 4 },
      { id: 'cs-abe', name: 'Abe Lindqvist', laborClassId: 'lc-td', role: 'Driver', active: true, lang: 'en', phone: '520-555-0178', weekHours: 46, daysStraight: 5, certs: [cert('cc-3', 'CDL medical card', anchor, -1)] },
    ],
    equipmentClasses: [
      { id: 'ec-320', code: 'E-320', name: 'CAT 320 Excavator', klass: 'Excavator', ownershipRate: 72, operatingRate: 56 },
      { id: 'ec-305', code: 'E-305', name: 'CAT 305 Mini Excavator', klass: 'Mini Excavator', ownershipRate: 38, operatingRate: 30 },
      { id: 'ec-420', code: 'E-420', name: 'CAT 420 Backhoe', klass: 'Backhoe', ownershipRate: 42, operatingRate: 36 },
      { id: 'ec-299', code: 'E-299', name: 'CAT 299 Track Loader', klass: 'Loader', ownershipRate: 34, operatingRate: 27 },
      { id: 'ec-rl', code: 'E-RL', name: 'Padfoot Roller', klass: 'Roller', ownershipRate: 30, operatingRate: 22 },
      { id: 'ec-dt', code: 'E-DT', name: 'Tandem Dump Truck', klass: 'Truck', ownershipRate: 40, operatingRate: 38 },
    ],
    materials: [
      { id: 'mat-sdr', code: 'M-SDR', description: '8" SDR-35 PVC', unit: 'LF', unitCost: 8.4, kind: 'Permanent Material' },
      { id: 'mat-mh', code: 'M-MH', description: '48" precast manhole', unit: 'EA', unitCost: 3150, kind: 'Permanent Material' },
      { id: 'mat-bed', code: 'M-BED', description: 'Bedding aggregate', unit: 'TN', unitCost: 17.6, kind: 'Construction Material' },
      { id: 'mat-abc', code: 'M-ABC', description: 'Aggregate base', unit: 'TN', unitCost: 15.9, kind: 'Permanent Material' },
    ],
    subcontractors: [
      { id: 'sub-tv', code: 'S-CCTV', name: 'CCTV inspection', unit: 'LF', unitCost: 2.1 },
      { id: 'sub-pave', code: 'S-PAVE', name: 'Trench patch paving', unit: 'SY', unitCost: 38 },
    ],
  }
}

function florence(): Estimate {
  return {
    id: 'est-flo', number: 'EST-2207', name: 'Florence Blvd 8" Sewer Replacement', owner: 'City of Casa Grande', location: 'Casa Grande, AZ', bidDate: '2026-09-17', status: 'Won',
    bondPct: 1.2, overheadPct: 9, taxPct: 0, profitPct: 8, indirects: 58000, balanced: true, convertedJobId: 'job-flo',
    competitors: [{ name: 'Copper State (this bid)', amount: 0 }],
    bidItems: [
      item('fb-100', '100', '8" SDR-35 Sewer Main', 4200, 'LF', [
        activity('fa-100', 'A', 'Trench, lay, and backfill 8" sewer', 4200, 'LF', 'UTL-01', 'UH', 24, 'Foreman, 320, track loader, 3 hands', [
          labor('fr-1', 'L-FM', 'Foreman', 175, 38, 36), labor('fr-2', 'L-OP', 'Operator', 350, 33, 35), labor('fr-3', 'L-LAB', 'Laborer', 525, 22, 33),
          equip('fr-4', 'E-320', 'CAT 320 Excavator', 175, 72, 56), equip('fr-5', 'E-299', 'Track loader', 175, 34, 27),
          res('fr-6', 'M-SDR', '8" SDR-35 PVC', 'Permanent Material', 4200, 'LF', 8.4, { crewTied: false }), res('fr-7', 'M-BED', 'Bedding', 'Construction Material', 1500, 'TN', 17.6, { crewTied: false }),
        ]),
      ]),
      item('fb-200', '200', '48" Manholes', 14, 'EA', [
        activity('fa-200', 'A', 'Set and channel manholes', 14, 'EA', 'UTL-01', 'UD', 1.4, 'Utility crew', [
          labor('fr-8', 'L-FM', 'Foreman', 100, 38, 36), labor('fr-9', 'L-LAB', 'Laborer', 200, 22, 33), equip('fr-10', 'E-320', 'CAT 320 Excavator', 100, 72, 56),
          res('fr-11', 'M-MH', '48" manhole', 'Permanent Material', 14, 'EA', 3150, { crewTied: false }),
        ]),
      ]),
      item('fb-300', '300', 'Service Reconnections', 62, 'EA', [
        activity('fa-300', 'A', 'Reconnect services', 62, 'EA', 'UTL-01', 'UD', 5, 'Mini-ex and 3 hands', [
          labor('fr-12', 'L-PL', 'Pipe Layer', 124, 27, 34), labor('fr-13', 'L-LAB', 'Laborer', 124, 22, 33), equip('fr-14', 'E-305', 'CAT 305 Mini', 124, 38, 30),
        ]),
      ]),
      item('fb-400', '400', 'Trench Patch Paving', 2300, 'SY', [
        activity('fa-400', 'A', 'Sub: patch paving', 2300, 'SY', 'SUB', 'UD', 600, 'Subcontract', [res('fr-15', 'S-PAVE', 'Patch paving', 'Subcontract', 2300, 'SY', 38, { crewTied: false })]),
      ]),
    ],
  }
}

function trekell(): Estimate {
  return {
    id: 'est-trk', number: 'EST-2219', name: 'Trekell Business Park Pad Grading', owner: 'Trekell Partners LLC', location: 'Casa Grande, AZ', bidDate: '2026-10-22', status: 'Won',
    bondPct: 0.8, overheadPct: 9, taxPct: 0, profitPct: 9, indirects: 21000, balanced: true, convertedJobId: 'job-trk',
    competitors: [{ name: 'Copper State (this bid)', amount: 0 }],
    bidItems: [
      item('tb-100', '100', 'Cut to Fill', 18500, 'CY', [
        activity('ta-100', 'A', 'Cut, haul on site, and compact', 18500, 'CY', 'ERTH-01', 'UH', 110, 'Foreman, 320, 2 trucks, roller', [
          labor('tr-1', 'L-FM', 'Foreman', 168, 38, 36), labor('tr-2', 'L-OP', 'Operator', 336, 33, 35), labor('tr-3', 'L-TD', 'Truck Driver', 336, 25, 33),
          equip('tr-4', 'E-320', 'CAT 320 Excavator', 168, 72, 56), equip('tr-5', 'E-RL', 'Padfoot roller', 168, 30, 22), equip('tr-6', 'E-DT', 'Dump truck', 336, 40, 38),
        ]),
      ]),
      item('tb-200', '200', 'Building Pad ABC', 3100, 'TN', [
        activity('ta-200', 'A', 'Place and compact pad base', 3100, 'TN', 'ERTH-01', 'UH', 70, 'Loader, roller, 2 hands', [
          labor('tr-7', 'L-OP', 'Operator', 88, 33, 35), labor('tr-8', 'L-LAB', 'Laborer', 88, 22, 33), equip('tr-9', 'E-299', 'Track loader', 44, 34, 27),
          res('tr-10', 'M-ABC', 'Aggregate base', 'Permanent Material', 3100, 'TN', 15.9, { crewTied: false }),
        ]),
      ]),
    ],
  }
}

function picacho(): Estimate {
  return {
    ...trekell(), id: 'est-pic', number: 'EST-2231', name: 'Picacho Water Line Looping', owner: 'Picacho Water Co.', status: 'Bidding', bidDate: '2027-01-14', convertedJobId: undefined, profitPct: 10,
    bidItems: [
      item('pb-100', '100', '6" C900 Water Main', 2600, 'LF', [
        activity('pa-100', 'A', 'Trench, lay, and backfill', 2600, 'LF', 'UTL-01', 'UH', 26, 'Utility crew', [
          labor('pr-1', 'L-FM', 'Foreman', 100, 38, 36), labor('pr-2', 'L-OP', 'Operator', 200, 33, 35), labor('pr-3', 'L-LAB', 'Laborer', 300, 22, 33), equip('pr-4', 'E-320', 'CAT 320 Excavator', 100, 72, 56),
          res('pr-5', 'M-PVC', '6" C900', 'Permanent Material', 2600, 'LF', 14.8, { crewTied: false }),
        ]),
      ]),
    ],
  }
}

function fleet(): Equipment[] {
  const unit = (id: string, code: string, name: string, klass: string, hours: number, lastPm: number, job: string | null, own: number, op: number, status: Equipment['status'] = 'Active'): Equipment => ({
    id, code, name, makeModel: name, klass, hourMeter: hours, mileMeter: 0, pmInterval: 250, lastPmHours: lastPm, hourlyRate: own + op, status, assignedJobId: job, preTrip: status === 'Down' ? 'Fail' : 'Pass', ownershipRate: own, operatingRate: op,
  })
  return [
    unit('cq-320', 'EX-20', 'CAT 320 Excavator', 'Excavator', 3310, 3120, 'job-trk', 72, 56),
    unit('cq-305', 'MX-35', 'CAT 305 Mini Excavator', 'Mini Excavator', 2204, 2040, 'job-flo', 38, 30),
    unit('cq-420', 'BH-42', 'CAT 420 Backhoe', 'Backhoe', 5120, 4850, 'job-flo', 42, 36),
    unit('cq-299', 'TL-29', 'CAT 299 Track Loader', 'Loader', 1870, 1790, 'job-flo', 34, 27),
    unit('cq-rl', 'RL-54', 'Padfoot Roller', 'Roller', 2660, 2590, 'job-trk', 30, 22, 'Down'),
    unit('cq-dt', 'DT-10', 'Tandem Dump Truck', 'Truck', 6480, 6330, 'job-trk', 40, 38),
  ]
}

export function createCopperState(): AppState {
  const anchor = workdayToday()
  const flo = florence()
  const trk = trekell()
  const pic = picacho()
  for (const estimate of [flo, trk, pic]) {
    const total = estimateTotals(estimate).bidTotal
    estimate.competitors = [
      { name: 'Copper State (this bid)', amount: Math.round(total) },
      { name: 'Pinal Underground', amount: Math.round(total * 1.034) },
      { name: 'Gila River Civil', amount: Math.round(total * 1.081) },
    ]
  }
  const jobFlo = {
    ...jobFromEstimate(flo, 'job-flo', 'JOB-2207', addWorkdays(anchor, -42), 'Active'),
    site: { address: 'E Florence Blvd at N Peart Rd, Casa Grande, AZ 85122', gate: 'Lane closure on the north side, enter at Peart', gateEs: 'Carril cerrado lado norte, entrar por Peart', parking: 'Church lot, back row only', parkingEs: 'Estacionamiento de la iglesia, última fila', superName: 'Dana Kessler', superPhone: '520-555-0170', lat: 32.8796, lon: -111.7092, endDate: addWorkdays(anchor, 110), ldPerDay: 950, overheadPerDay: 780 },
  }
  const jobTrk = {
    ...jobFromEstimate(trk, 'job-trk', 'JOB-2219', addWorkdays(anchor, -20), 'Active'),
    site: { address: '1800 N Trekell Rd, Casa Grande, AZ 85122', gate: 'Construction entrance off Kortsen', gateEs: 'Entrada de obra por Kortsen', parking: 'Pad B, south end', parkingEs: 'Plataforma B, lado sur', superName: 'Dana Kessler', superPhone: '520-555-0170', lat: 32.8972, lon: -111.7404, endDate: addWorkdays(anchor, 30), ldPerDay: 500, overheadPerDay: 640 },
  }
  const card = (id: string, jobId: string, foreman: string, daysAgo: number, diary: string, lines: TimeCard['lines']): TimeCard => ({ id, jobId, date: addWorkdays(anchor, -daysAgo), foreman, weather: 'Clear', shift: 'Day', diary, crewSize: 5, laborRate: 28, burdenPct: 34, equipRate: 90, lines })
  const code = (jobId: 'flo' | 'trk', number: string) => (jobId === 'flo' ? jobFlo : jobTrk).costCodes.find((row) => row.code === number)?.id ?? ''
  const week = startOfWeek()
  const dispatch: DispatchAssignment[] = Array.from({ length: 6 }, (_, index) => addDays(week, index)).flatMap((date, index) =>
    (
      [
        ['job-flo', 'foreman', 'cs-ramon', 'Ramón Valdez'], ['job-trk', 'foreman', 'cs-kurt', 'Kurt Jensen'], ['job-flo', 'crew', 'crew-utl', 'UTL-01 Utility'], ['job-trk', 'crew', 'crew-erth', 'ERTH-01 Earthwork'],
        ['job-flo', 'equipment', 'cq-305', 'CAT 305 Mini Excavator'], ['job-trk', 'equipment', 'cq-320', 'CAT 320 Excavator'],
      ] as const
    ).map(([jobId, kind, resourceId, resourceName], row) => ({ id: `cd-${index}-${row}`, date, day: weekdayLabel(date), shift: 'Day' as const, jobId, kind, resourceId, resourceName })),
  )
  const ops = emptyOps(anchor)
  const state: AppState = {
    schemaVersion: SCHEMA_VERSION,
    ...ops,
    demoAnchor: anchor,
    usage: seedUsage(9),
    economics: { ...defaultEconomics(9), hostingMonthly: 260, supportMonthly: 240, setupFee: 1800, projectValue: 430_000, savingsPct: 3 },
    spendCaps: { dailyUsd: 10, monthlyUsd: 120, softAlertPct: 70, hardAlertPct: 90 },
    flags: seedFlags('job-flo', 101, [
      ['cg-f1', 5, 'safety', 'high', 'ct-1', 'Trench box pins missing on the west end', 'Hugo Beltrán', 'Day Worker', 'Superintendent', 'Dana Kessler', 'in-progress'],
      ['cg-f2', 30, 'defect', 'low', 'ct-4', 'Grout voids at the MH-3 frame', 'Inés Robles', 'Day Worker', 'Site Boss', 'Ramón Valdez', 'fixed'],
    ]),
    company: defaultCompany({ name: 'Copper State Utility & Earthwork', city: 'Casa Grande, AZ', location: 'Casa Grande, AZ', accent: '#35b5a6', initials: 'CU', defaultOverheadPct: 9, defaultProfitPct: 9, lat: 32.8795, lon: -111.7574 }),
    rateBook: rateBook(anchor),
    estimates: [flo, trk, pic],
    jobs: [jobFlo, jobTrk],
    timecards: [
      card('cc-1', 'job-flo', 'Ramón Valdez', 9, '340 LF from MH-3. Good ground.', [line('cl-1', code('flo', '100'), 'cs-ramon', 'lc-fm', 38, 36, 10, 0, 'cq-320', 10, 128, 0), line('cl-2', code('flo', '100'), 'cs-hugo', 'lc-lab', 22, 33, 40, 0, 'cq-299', 10, 61, 340)]),
      card('cc-2', 'job-flo', 'Ramón Valdez', 6, 'Caliche at 5 ft from MH-4. Slow.', [line('cl-3', code('flo', '100'), 'cs-ramon', 'lc-fm', 38, 36, 20, 4, 'cq-305', 22, 68, 0), line('cl-4', code('flo', '100'), 'cs-hugo', 'lc-lab', 22, 33, 80, 16, 'cq-299', 20, 61, 390)]),
      card('cc-3', 'job-flo', 'Ramón Valdez', 3, 'Still in caliche. Mini-ex cannot keep up.', [line('cl-5', code('flo', '100'), 'cs-ramon', 'lc-fm', 38, 36, 20, 6, 'cq-305', 26, 68, 0), line('cl-6', code('flo', '100'), 'cs-hugo', 'lc-lab', 22, 33, 80, 24, 'cq-299', 24, 61, 210)]),
      card('cc-4', 'job-flo', 'Ramón Valdez', 2, 'Set MH-3 and MH-4.', [line('cl-7', code('flo', '200'), 'cs-ines', 'lc-pl', 27, 34, 40, 2, 'cq-420', 14, 78, 3)]),
      card('cc-5', 'job-trk', 'Kurt Jensen', 8, 'Balanced cut on the west half.', [line('cl-8', code('trk', '100'), 'cs-wade', 'lc-op', 33, 35, 30, 0, 'cq-320', 28, 128, 0), line('cl-9', code('trk', '100'), 'cs-abe', 'lc-td', 25, 33, 60, 0, 'cq-dt', 56, 78, 3900)]),
      card('cc-6', 'job-trk', 'Kurt Jensen', 4, 'East half. Trucks waiting on the loader.', [line('cl-10', code('trk', '100'), 'cs-wade', 'lc-op', 33, 35, 40, 0, 'cq-320', 38, 128, 0), line('cl-11', code('trk', '100'), 'cs-abe', 'lc-td', 25, 33, 80, 6, 'cq-dt', 76, 78, 4100)]),
    ],
    fieldNotes: [{ id: 'cn-1', jobId: 'job-flo', date: addWorkdays(anchor, -3), author: 'Ramón Valdez', weather: 'Clear', notes: 'Caliche from MH-4 east. Requested the 320 back from Trekell.' }],
    tmTickets: [],
    changeOrders: [{ id: 'cp-1', jobId: 'job-flo', number: 'PCO-003', title: 'Relocate unmarked irrigation line at Peart', costCodeId: code('flo', '100'), amount: 6850, status: 'Submitted', tm: true, notes: 'Photos and time sheets sent to the City.' }],
    dispatch,
    equipment: fleet(),
    meterReadings: [],
    fuelEntries: [],
    workOrders: [{ id: 'cw-1', equipmentId: 'cq-rl', number: 'WO-4401', description: 'Vibratory drive bearing noise', priority: 'High', status: 'In Progress', opened: addWorkdays(anchor, -1), hours: 14, partsCost: 860, laborCost: 540, isPm: false }],
    safety: [{ id: 'cf-1', jobId: 'job-flo', date: addWorkdays(anchor, -1), kind: 'Toolbox Talk', status: 'Closed', topic: 'Working next to live traffic', foreman: 'Ramón Valdez', crewSigned: 5, crewSize: 5, attendees: [], hazards: 'Backing trucks, lane intrusion', notes: '' }],
    incidentFreeSince: '2026-02-03',
    activeEstimateId: 'est-flo',
    activeJobId: 'job-flo',
    selectedBidItemId: 'fb-100',
    selectedActivityId: 'fa-100',
    users: [
      { id: 'cu-1', name: 'Dana Kessler', email: 'dana@copperstate.example', role: 'Superintendent', active: true, title: 'Superintendent' },
      { id: 'cu-2', name: 'Lena Ortiz', email: 'lena@copperstate.example', role: 'Admin', active: true, title: 'Owner' },
      { id: 'cu-3', name: 'Marcus Bell', email: 'marcus@copperstate.example', role: 'Project Manager', active: true, title: 'Project Manager' },
      { id: 'cu-4', name: 'Ramón Valdez', email: '', role: 'Site Boss', active: true, title: 'Utility Foreman' },
      { id: 'cu-5', name: 'Hugo Beltrán', email: '', role: 'Day Worker', active: true, title: 'Laborer' },
    ],
    previewRole: 'Project Manager',
    rbac: defaultRbac(),
    enabledModules: defaultEnabledModules(),
    ai: defaultAiSettings(),
    crews: [
      { id: 'crew-utl', code: 'UTL-01', name: 'Pipe and utility crew', nameEs: 'Cuadrilla de tubería', foremanId: 'cs-ramon', memberIds: ['cs-eli', 'cs-ines', 'cs-hugo', 'cs-tj'], color: '#1f6fb2' },
      { id: 'crew-erth', code: 'ERTH-01', name: 'Earthwork crew', nameEs: 'Cuadrilla de excavación', foremanId: 'cs-kurt', memberIds: ['cs-wade', 'cs-abe'], color: '#b86e00' },
    ],
    tasks: [
      ...seedTasks(anchor, 'job-flo', [
        ['ct-1', 'crew-utl', 0, 6, 4, 'Trench sewer main, MH-5 to MH-6', 'Zanja del drenaje, MH-5 a MH-6', 'MH-5 to MH-6', 'cc-fb-100', { target: 'Open 90 feet at 6 feet deep. Box in before entry', targetEs: 'Abrir 90 pies a 6 pies de hondo. Caja antes de entrar', equipmentIds: ['cq-305'], weather: 'trench', critical: true, status: 'in-progress' }],
        ['ct-2', 'crew-utl', 0, 10, 3, 'Lay 8 in. sewer, MH-5 to MH-6', 'Tender drenaje de 8 pulg., MH-5 a MH-6', 'MH-5 to MH-6', 'cc-fb-100', { target: 'Set 5 sticks on grade', targetEs: 'Poner 5 tramos a nivel', dependsOn: ['ct-1'], weather: 'trench', critical: true }],
        ['ct-3', 'crew-utl', 0, 13, 3, 'Backfill and plate the crossing', 'Rellenar y poner placa en el cruce', 'MH-5 to MH-6', 'cc-fb-100', { target: 'Road plated and swept by 4 PM', targetEs: 'Calle con placa y barrida a las 4 PM', dependsOn: ['ct-2'], equipmentIds: ['cq-299'] }],
        ['ct-4', 'crew-utl', 1, 6, 9, 'Set manholes MH-6 and MH-7', 'Colocar pozos MH-6 y MH-7', 'MH-6', 'cc-fb-200', { target: 'Two manholes set and grouted', targetEs: 'Dos pozos colocados y con mortero', dependsOn: ['ct-3'], equipmentIds: ['cq-420'], critical: true }],
        ['ct-5', 'crew-utl', 2, 6, 18, 'Sewer main, MH-7 to MH-8', 'Drenaje, MH-7 a MH-8', 'MH-7 to MH-8', 'cc-fb-100', { dependsOn: ['ct-4'], equipmentIds: ['cq-320'], weather: 'trench', critical: true }],
        ['ct-6', 'crew-utl', 5, 6, 40, 'Service reconnections, block 1400', 'Reconexiones, cuadra 1400', 'Block 1400', 'cc-fb-300', { dependsOn: ['ct-5'], equipmentIds: ['cq-305'] }],
        ['ct-7', 'crew-utl', 11, 6, 40, 'Sewer main, MH-8 to MH-10', 'Drenaje, MH-8 a MH-10', 'MH-8 to MH-10', 'cc-fb-100', { dependsOn: ['ct-6'], equipmentIds: ['cq-320', 'cq-299'], weather: 'trench', critical: true }],
      ]),
      ...seedTasks(anchor, 'job-trk', [
        ['ct-8', 'crew-erth', 0, 6, 9, 'Cut to fill, pad B', 'Corte y relleno, plataforma B', 'Pad B', 'cc-tb-100', { target: 'Move 900 yards', targetEs: 'Mover 900 yardas', equipmentIds: ['cq-320', 'cq-dt'], weather: 'earthwork', status: 'in-progress' }],
        ['ct-9', 'crew-erth', 1, 6, 8, 'Compact pad B', 'Compactar plataforma B', 'Pad B', 'cc-tb-100', { target: 'Pass density before the tech leaves at 3', targetEs: 'Pasar densidad antes de las 3', dependsOn: ['ct-8'], equipmentIds: ['cq-rl'], weather: 'earthwork', critical: true }],
        ['ct-10', 'crew-erth', 2, 6, 9, 'Pour loading dock slab', 'Colado de losa del andén', 'Dock', 'cc-tb-200', { target: '28 yards, broom finish', targetEs: '28 yardas, acabado escobillado', dependsOn: ['ct-9'], equipmentIds: ['cq-320'], weather: 'concrete', critical: true }],
        ['ct-11', 'crew-erth', 4, 6, 30, 'Pad base, buildings 1 and 2', 'Base de plataformas 1 y 2', 'Pads 1-2', 'cc-tb-200', { dependsOn: ['ct-10'], equipmentIds: ['cq-299', 'cq-rl'], weather: 'earthwork' }],
        ['ct-12', 'crew-erth', 9, 6, 30, 'Detention basin excavation', 'Excavación de la laguna', 'Basin', 'cc-tb-100', { dependsOn: ['ct-11'], equipmentIds: ['cq-320', 'cq-dt'], weather: 'earthwork' }],
      ]),
    ],
    gates: [
      ...seedGates(anchor, 'job-flo', [
        ['cg-1', 'locate', 'Blue Stake locate, Florence Blvd MH-5 to MH-8', 'BS-2612-07733', 0, 2, 12400, 'Arizona 811', ['ct-1', 'ct-5'], { status: 'confirmed', expires: addWorkdays(anchor, 1) }],
        ['cg-2', 'traffic', 'Lane closure extension, Florence Blvd', 'CG-TCP-88', 2, 4, 8600, 'City Traffic', ['ct-5'], {}],
        ['cg-3', 'delivery', 'Manhole barrels MH-6 and MH-7', 'PO 1182, Arizona Precast', 1, 3, 5200, 'Arizona Precast', ['ct-4'], { status: 'confirmed' }],
        ['cg-4', 'subcontractor', 'CCTV crew, MH-1 to MH-5', 'PipeVision', 6, 5, 2900, 'PipeVision', ['ct-6'], {}],
      ]),
      ...seedGates(anchor, 'job-trk', [
        ['cg-5', 'inspection', 'Pad B density and proof-roll', 'GeoTest', 1, 1, 3600, 'GeoTest lab', ['ct-9'], {}],
        ['cg-6', 'permit', 'Dust control permit renewal', 'Pinal County AQ', 5, 7, 7400, 'Pinal County', ['ct-12'], {}],
      ]),
    ],
    haulTickets: [
      { id: 'ch-1', jobId: 'job-flo', date: addWorkdays(anchor, -2), material: 'Bedding aggregate', supplier: 'Coolidge Rock', invoicedLoads: 14, scaleLoads: 12, invoicedTons: 308, scaleTons: 263, unitPrice: 17.6, status: 'open' },
      { id: 'ch-2', jobId: 'job-trk', date: addWorkdays(anchor, -1), material: 'Aggregate base', supplier: 'Coolidge Rock', invoicedLoads: 22, scaleLoads: 22, invoicedTons: 484, scaleTons: 480, unitPrice: 15.9, status: 'matched' },
    ],
    optimizer: {
      takt: { ...ops.optimizer.takt, taskId: 'ct-1', lengthFt: 90, widthFt: 2.5, depthFt: 6, crewBurn: 76, downstreamBurn: 178, swapCost: 480 },
      cut: {
        ...ops.optimizer.cut, jobId: 'job-flo', material: '8 in. SDR-35 PVC, 13 ft and 20 ft sticks', stocks: [{ id: 'st-13', length: 156, price: 112 }, { id: 'st-20', length: 240, price: 168 }], remnants: [74],
        pieces: [{ id: 'cx-1', label: 'Service wye', length: 66, qty: 8 }, { id: 'cx-2', label: 'MH stub', length: 38, qty: 10 }, { id: 'cx-3', label: 'Tie-in', length: 104, qty: 5 }, { id: 'cx-4', label: 'Crossing', length: 131, qty: 3 }],
      },
      pour: { ...ops.optimizer.pour, taskId: 'ct-10', date: addWorkdays(anchor, 2), startHour: 11, volumeCy: 28, areaSf: 1500, crewBurn: 128 },
      crewload: { ...ops.optimizer.crewload, jobId: 'job-flo', slipHours: 18, crewSize: 5, baseRate: 28.6, equipBurn: 129, floatDays: 0.5, ldPerDay: 950, overheadPerDay: 780, mobCost: 1900, supervisionPerDay: 420 },
      fleet: { dieselPrice: 3.79, idleTargetPct: 20 },
    },
    actingEmployeeId: 'cs-hugo',
  }
  return seedVoice(state, anchor, 'cs-ramon', 'job-flo', 'ct-1')
}
