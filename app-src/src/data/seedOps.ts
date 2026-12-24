import { defaultCaps, defaultEconomics, llmCost, pricing, smsCost, sttCost, usageEvent } from '../lib/economics'
import { SLA_HOURS } from '../lib/flags'
import { addDays, addWorkdays } from '../lib/format'
import { defaultHarness } from '../lib/harness'
import { defaultLocationPolicy } from '../lib/location'
import { demoScripts } from '../lib/voice/demos'
import { buildVoiceRecord } from '../lib/voice/record'
import type { AppState, Employee } from '../types'
import type { Certification, Crew, CrewTask, OpsState, OptimizerInputs, QualityFlag, ReadinessGate, UsageEvent } from '../typesOps'

export function defaultOptimizer(anchor: string): OptimizerInputs {
  return {
    takt: {
      taskId: '', taskType: 'trench', soil: 'caliche', lengthFt: 110, widthFt: 2.5, depthFt: 5, volumeBcy: 400, machineId: 'mini', bookedHours: 4, crewBurn: 81, downstreamBurn: 210, haulMiles: 1.5, trucks: 1, truckCy: 14, haulOff: false, swapCost: 650,
    },
    cut: {
      jobId: '',
      material: '8 in. SDR-35 PVC, 20 ft sticks',
      stocks: [{ id: 'st-20', length: 240, price: 168 }],
      remnants: [96, 62],
      kerf: 0.125,
      jointAllowance: 6,
      reusableMin: 36,
      pieces: [
        { id: 'cp-1', label: 'MH-4 stub', length: 88, qty: 6 },
        { id: 'cp-2', label: 'Lateral riser', length: 134, qty: 7 },
        { id: 'cp-3', label: 'Cleanout tee', length: 52, qty: 9 },
        { id: 'cp-4', label: 'Closure piece', length: 146, qty: 4 },
        { id: 'cp-5', label: 'Service tie-in', length: 71, qty: 5 },
        { id: 'cp-6', label: 'Crossing run', length: 318, qty: 2 },
      ],
    },
    pour: { taskId: '', date: addWorkdays(anchor, 1), startHour: 11, volumeCy: 34, costPerCy: 178, areaSf: 620, concreteTempF: 72, crewBurn: 132 },
    crewload: {
      jobId: '', slipHours: 24, crewSize: 5, baseRate: 31, burdenPct: 36, equipBurn: 147, otHoursPerDay: 2, weeklyHours: 50, floatDays: 1, ldPerDay: 1850, overheadPerDay: 1420, mobCost: 3200, supervisionPerDay: 620, resequencePct: 45, resequenceCost: 900,
    },
    fleet: { dieselPrice: 3.89, idleTargetPct: 20 },
  }
}

export function emptyOps(anchor: string): OpsState {
  return {
    shifts: [],
    locationPolicy: defaultLocationPolicy(),
    flags: [],
    attachments: [],
    harness: defaultHarness(),
    harnessHistory: [],
    briefings: [],
    usage: [],
    spendCaps: defaultCaps(),
    economics: defaultEconomics(20),
    crews: [],
    tasks: [],
    gates: [],
    haulTickets: [],
    voiceLog: [],
    audit: [],
    syncedSeq: 0,
    notices: [],
    savings: [],
    optimizer: defaultOptimizer(anchor),
    jsaSigned: {},
    actingEmployeeId: '',
    workerLang: 'en',
    demoAnchor: '',
  }
}

type TaskSeed = [id: string, crewId: string, day: number, start: number, hours: number, title: string, titleEs: string, zone: string, code: string, extra?: Partial<CrewTask>]

export function seedTasks(anchor: string, jobId: string, rows: TaskSeed[]): CrewTask[] {
  return rows.map(([id, crewId, day, startHour, hours, title, titleEs, zone, costCodeId, extra]) => ({
    id, jobId, crewId, title, titleEs, zone, costCodeId, startHour, hours,
    date: addWorkdays(anchor, day),
    target: `Finish in ${hours} hrs`,
    targetEs: `Terminar en ${hours} hrs`,
    status: 'ready',
    delayHrs: 0,
    delayReason: '',
    dependsOn: [],
    equipmentIds: [],
    weather: 'none',
    critical: false,
    ...extra,
  }))
}

type FlagSeed = [id: string, hoursAgo: number, kind: QualityFlag['kind'], severity: QualityFlag['severity'], taskId: string, detail: string, by: string, byRole: string, ownerRole: string, owner: string, status: QualityFlag['status']]

export function seedFlags(jobId: string, first: number, rows: FlagSeed[]): QualityFlag[] {
  return rows.map(([id, hoursAgo, kind, severity, taskId, detail, by, byRole, ownerRole, owner, status], i) => {
    const raised = Date.now() - hoursAgo * 3_600_000
    const at = new Date(raised).toISOString()
    return {
      id, number: `Q-${first + i}`, at, jobId, taskId, kind, severity, title: detail.split('.')[0], detail, reporterId: '', reportedBy: by, reportedRole: byRole, ownerRole, ownerName: owner,
      dueAt: new Date(raised + SLA_HOURS[severity] * 3_600_000).toISOString(),
      status,
      history: [{ at, by, status: 'new', note: '' }, ...(status === 'new' ? [] : [{ at: new Date(raised + 1_500_000).toISOString(), by: owner, status, note: status === 'verified' ? 'Checked on site' : '' }])],
      attachmentIds: [], voiceId: '', taskRef: '', changeOrderRef: '', geo: null,
    }
  })
}

/** Two weeks of metered activity at list price, so the cost screens open with a real shape. */
export function seedUsage(seats: number): UsageEvent[] {
  const rows: UsageEvent[] = []
  const now = Date.now()
  for (let day = 14; day >= 1; day -= 1) {
    const at = new Date(now - day * 86_400_000).toISOString()
    const busy = 0.8 + ((day * 7) % 5) * 0.1
    const calls = Math.round(seats * 2.2 * busy)
    const seconds = Math.round(seats * 190 * busy)
    const size = { inputTokens: calls * 2900, cachedTokens: calls * 1900, outputTokens: calls * 510 }
    rows.push(usageEvent({ id: `us-l${day}`, at, kind: 'llm', harnessId: 'voice', role: 'Site Boss', provider: pricing.llm.fast.provider, model: pricing.llm.fast.model, ...size, costUsd: llmCost('fast', size) }))
    rows.push(usageEvent({ id: `us-r${day}`, at, kind: 'llm', harnessId: 'worker', role: 'Day Worker', costUsd: 0 }))
    rows.push(usageEvent({ id: `us-s${day}`, at, kind: 'stt', harnessId: 'voice', role: 'Day Worker', provider: pricing.stt.provider, model: pricing.stt.model, audioSeconds: seconds, costUsd: sttCost(seconds) }))
    rows.push(usageEvent({ id: `us-m${day}`, at, kind: 'sms', harnessId: 'worker', role: 'Day Worker', provider: pricing.sms.provider, model: 'sms', messages: seats * 3, costUsd: smsCost(seats * 3) }))
    if (day % 4 === 0) {
      const claim = { inputTokens: 26_000, cachedTokens: 0, outputTokens: 11_000 }
      rows.push(usageEvent({ id: `us-c${day}`, at, kind: 'llm', harnessId: 'pm', role: 'Project Manager', provider: pricing.llm.reasoning.provider, model: pricing.llm.reasoning.model, ...claim, costUsd: llmCost('reasoning', claim) }))
    }
  }
  return rows
}

type GateSeed = [id: string, kind: ReadinessGate['kind'], title: string, ref: string, needDay: number, leadDays: number, exposure: number, contact: string, taskIds: string[], extra?: Partial<ReadinessGate>]

export function seedGates(anchor: string, jobId: string, rows: GateSeed[]): ReadinessGate[] {
  return rows.map(([id, kind, title, ref, needDay, leadDays, exposure, contact, taskIds, extra]) => ({
    id, jobId, kind, title, ref, leadDays, exposure, contact, taskIds,
    needBy: addWorkdays(anchor, needDay),
    status: 'open',
    rainSensitive: false,
    ...extra,
  }))
}

export function cert(id: string, name: string, anchor: string, days: number): Certification {
  return { id, name, expires: addDays(anchor, days) }
}

/** Run the real pipeline over two scripted notes so the evidence inbox opens with something in it. */
export function seedVoice(state: AppState, anchor: string, authorId: string, jobId: string, taskId: string): AppState {
  const scripts = demoScripts(state)
  const author = state.rateBook.employees.find((row) => row.id === authorId)
  const make = (id: string, daysAgo: number, time: string) => {
    const script = scripts.find((row) => row.id === id) ?? scripts[0]
    return buildVoiceRecord({
      state, jobId, taskId, authorId, authorName: author?.name ?? '', authorRole: 'Site Boss', transcript: script.raw, noiseScore: script.noise, engine: 'Demo simulator', timestampIso: new Date(`${addWorkdays(anchor, -daysAgo)}T${time}`).toISOString(), pair: { en: script.en, es: script.es },
    })
  }
  const hours = make('horas', 2, '15:42:10')
  const at = new Date(Date.parse(hours.timestampIso) + 95_000).toISOString()
  hours.resolutions = hours.flags.filter((flag) => flag.confirm).map((flag) => ({ at, by: hours.authorName, flagId: flag.id, value: flag.options[0]?.value ?? flag.suggestion }))
  hours.decisions = hours.distilledFields.map((field) => ({ at, by: hours.authorName, fieldId: field.id, status: 'accepted', values: field.values, ref: 'Posted before this demo opened' }))
  return { ...state, voiceLog: [hours, make('utility', 1, '13:40:33')] }
}

const SONORAN_CREWS: Crew[] = [
  { id: 'crew-exc', code: 'EXC-01', name: 'Earthwork crew', nameEs: 'Cuadrilla de excavación', foremanId: 'emp-luis', memberIds: ['emp-op1', 'emp-td1', 'emp-lab2'], color: '#b86e00' },
  { id: 'crew-pipe', code: 'PIPE-02', name: 'Pipe crew', nameEs: 'Cuadrilla de tubería', foremanId: 'emp-marisol', memberIds: ['emp-op2', 'emp-pl1', 'emp-lab1', 'emp-mateo'], color: '#1f6fb2' },
  { id: 'crew-str', code: 'STR-01', name: 'Structures crew', nameEs: 'Cuadrilla de estructuras', foremanId: 'emp-beto', memberIds: ['emp-lupe', 'emp-tomas'], color: '#6b4fa3' },
  { id: 'crew-abc', code: 'ABC-01', name: 'Base crew', nameEs: 'Cuadrilla de base', foremanId: 'emp-gil', memberIds: ['emp-ray'], color: '#1f7a4d' },
  { id: 'crew-pave', code: 'PAVE-01', name: 'Paving crew', nameEs: 'Cuadrilla de pavimento', foremanId: 'emp-hank', memberIds: ['emp-dee'], color: '#3c4a57' },
]

export function sonoranPeople(anchor: string): { add: Employee[]; patch: Record<string, Partial<Employee>> } {
  return {
    add: [
      { id: 'emp-mateo', name: 'Mateo Delgado', laborClassId: 'lc-lab', role: 'Laborer', active: true, lang: 'es', phone: '520-555-0148', weekHours: 44, daysStraight: 5 },
      { id: 'emp-beto', name: 'Beto Salinas', laborClassId: 'lc-fm', role: 'Foreman', active: true, lang: 'es', phone: '520-555-0131', weekHours: 46, daysStraight: 5 },
      { id: 'emp-lupe', name: 'Lupe Cárdenas', laborClassId: 'lc-fn', role: 'Laborer', active: true, lang: 'es', phone: '520-555-0152', weekHours: 42, daysStraight: 4 },
      { id: 'emp-tomas', name: 'Tomás Rivera', laborClassId: 'lc-lab', role: 'Laborer', active: true, lang: 'es', phone: '520-555-0157', weekHours: 40, daysStraight: 4 },
      { id: 'emp-gil', name: 'Gil Ortega', laborClassId: 'lc-op', role: 'Operator', active: true, lang: 'en', phone: '520-555-0119', weekHours: 45, daysStraight: 5 },
      { id: 'emp-ray', name: 'Ray Whitehorse', laborClassId: 'lc-op', role: 'Operator', active: true, lang: 'en', phone: '520-555-0122', weekHours: 43, daysStraight: 4 },
      { id: 'emp-dee', name: 'Dee Franklin', laborClassId: 'lc-op', role: 'Operator', active: true, lang: 'en', phone: '520-555-0163', weekHours: 40, daysStraight: 4 },
    ],
    patch: {
      'emp-luis': { lang: 'en', phone: '520-555-0102', weekHours: 49, daysStraight: 6 },
      'emp-marisol': { lang: 'es', phone: '520-555-0104', weekHours: 48, daysStraight: 5, certs: [cert('ct-1', 'Trench competent person', anchor, 5)] },
      'emp-op1': { lang: 'en', phone: '520-555-0110', weekHours: 57, daysStraight: 11, certs: [cert('ct-2', 'OSHA 30', anchor, 210)] },
      'emp-op2': { lang: 'en', phone: '520-555-0113', weekHours: 53, daysStraight: 7, certs: [cert('ct-3', 'Crane signal person', anchor, -3)] },
      'emp-pl1': { lang: 'en', phone: '520-555-0116', weekHours: 46, daysStraight: 5 },
      'emp-lab1': { lang: 'en', phone: '520-555-0120', weekHours: 44, daysStraight: 5 },
      'emp-lab2': { lang: 'en', phone: '520-555-0121', weekHours: 45, daysStraight: 5 },
      'emp-td1': { lang: 'en', phone: '520-555-0125', weekHours: 47, daysStraight: 6, certs: [cert('ct-4', 'CDL medical card', anchor, 12)] },
      'emp-hank': { lang: 'en', phone: '520-555-0106', weekHours: 41, daysStraight: 4 },
      'emp-supt': { lang: 'en', phone: '520-555-0100', weekHours: 52, daysStraight: 6 },
    },
  }
}

export function sonoranOps(anchor: string): OpsState {
  const base = emptyOps(anchor)
  const marana = seedTasks(anchor, 'job-marana', [
    ['tk-lat5', 'crew-pipe', 0, 6, 4, 'Trench lateral 5, Sta 14+10', 'Zanja lateral 5, Est. 14+10', 'Lateral 5', 'cc-mb-200', { target: 'Open 110 feet of trench, 5 feet deep. Box goes in before anyone does', targetEs: 'Abrir 110 pies de zanja, 5 pies de hondo. La caja entra antes que cualquier persona', equipmentIds: ['eq-mini'], weather: 'trench', critical: true, status: 'in-progress' }],
    ['tk-lay5', 'crew-pipe', 0, 10, 3, 'Lay 8 in. pipe, lateral 5', 'Tender tubería de 8 pulg., lateral 5', 'Lateral 5', 'cc-mb-200', { target: 'Set 6 sticks and check grade on every joint', targetEs: 'Poner 6 tramos y revisar el nivel en cada junta', dependsOn: ['tk-lat5'], weather: 'trench', critical: true }],
    ['tk-bf5', 'crew-pipe', 0, 13, 3, 'Bed and backfill lateral 5', 'Cama y relleno, lateral 5', 'Lateral 5', 'cc-mb-200', { target: 'Backfill in 8-inch lifts and leave the road plated and clean', targetEs: 'Rellenar en capas de 8 pulgadas y dejar la calle con placa y limpia', dependsOn: ['tk-lay5'], equipmentIds: ['eq-950b'], weather: 'trench' }],
    ['tk-box', 'crew-pipe', 1, 6, 8, 'Set box culvert sections 7 to 12', 'Colocar cajones 7 al 12', 'Box culvert', 'cc-mb-300', { target: 'Set 6 sections. Nobody under the load', targetEs: 'Colocar 6 secciones. Nadie debajo de la carga', dependsOn: ['tk-bf5'], equipmentIds: ['eq-cr', 'eq-336b'], critical: true }],
    ['tk-rcp1', 'crew-pipe', 2, 6, 9, 'Install 36 in. RCP, Sta 15+00 to 16+20', 'Instalar RCP de 36 pulg., Est. 15+00 a 16+20', 'Mainline', 'cc-mb-200', { target: 'Lay 120 feet. Bedding ready before the first joint', targetEs: 'Tender 120 pies. Cama lista antes de la primera junta', dependsOn: ['tk-box'], equipmentIds: ['eq-336b', 'eq-950'], weather: 'trench', critical: true }],
    ['tk-rcp2', 'crew-pipe', 3, 6, 18, 'Install 36 in. RCP, Sta 16+20 to 18+60', 'Instalar RCP de 36 pulg., Est. 16+20 a 18+60', 'Mainline', 'cc-mb-200', { dependsOn: ['tk-rcp1'], equipmentIds: ['eq-336b', 'eq-950b'], weather: 'trench', critical: true }],
    ['tk-hw3f', 'crew-str', 0, 6, 8, 'Form and tie headwall 3', 'Cimbra y varilla, cabezal 3', 'Outlet', 'cc-mb-400', { target: 'Forms plumb and steel tied for the 7 AM inspection', targetEs: 'Cimbra a plomo y varilla amarrada para la inspección de las 7 AM', status: 'in-progress' }],
    ['tk-hw3p', 'crew-str', 1, 11, 5, 'Pour headwall 3', 'Colado del cabezal 3', 'Outlet', 'cc-mb-400', { target: '34 yards. Wet cure on as soon as it takes a thumbprint', targetEs: '34 yardas. Curado húmedo en cuanto aguante el pulgar', dependsOn: ['tk-hw3f'], weather: 'concrete', critical: true }],
    ['tk-hw3s', 'crew-str', 3, 6, 6, 'Strip headwall 3 and patch', 'Descimbrar cabezal 3 y resanar', 'Outlet', 'cc-mb-400', { dependsOn: ['tk-hw3p'] }],
    ['tk-hw4f', 'crew-str', 4, 6, 16, 'Form and tie headwall 4', 'Cimbra y varilla, cabezal 4', 'Outlet', 'cc-mb-400', { dependsOn: ['tk-hw3s'] }],
    ['tk-hw4p', 'crew-str', 6, 6, 5, 'Pour headwall 4', 'Colado del cabezal 4', 'Outlet', 'cc-mb-400', { dependsOn: ['tk-hw4f'], weather: 'concrete', critical: true }],
    ['tk-rr', 'crew-exc', 9, 6, 16, 'Riprap apron at outlet', 'Enrocado en la salida', 'Outlet', 'cc-mb-500', { dependsOn: ['tk-hw4p'], equipmentIds: ['eq-336'], weather: 'earthwork' }],
    ['tk-rcp3', 'crew-pipe', 6, 6, 30, 'Install 36 in. RCP, Sta 18+60 to 22+00', 'Instalar RCP de 36 pulg., Est. 18+60 a 22+00', 'Mainline', 'cc-mb-200', { dependsOn: ['tk-rcp2'], equipmentIds: ['eq-336b', 'eq-950b'], weather: 'trench', critical: true }],
    ['tk-cb', 'crew-pipe', 18, 6, 30, 'Catch basins CB-12 to CB-16', 'Registros CB-12 a CB-16', 'Mainline', 'cc-mb-200', { dependsOn: ['tk-rcp3'], equipmentIds: ['eq-336b'], weather: 'trench' }],
    ['tk-chan', 'crew-exc', 16, 6, 30, 'Channel excavation and trim', 'Excavación y afine del canal', 'Channel', 'cc-mb-600', { dependsOn: ['tk-rr'], equipmentIds: ['eq-336', 'eq-d6'], weather: 'earthwork' }],
  ])
  const i10 = seedTasks(anchor, 'job-i10', [
    ['tk-cut1', 'crew-exc', 0, 6, 9, 'Cut and haul, Sta 214 to 218', 'Corte y acarreo, Est. 214 a 218', 'WB mainline', 'cc-bi-300', { target: 'Move 1,600 yards. Keep 4 trucks turning', targetEs: 'Mover 1,600 yardas. Mantener 4 camiones girando', equipmentIds: ['eq-336', 'eq-d6'], weather: 'earthwork', status: 'in-progress' }],
    ['tk-cut2', 'crew-exc', 1, 6, 9, 'Cut and haul, Sta 218 to 222', 'Corte y acarreo, Est. 218 a 222', 'WB mainline', 'cc-bi-300', { target: 'Move 1,600 yards. Watch the soft spot at 219', targetEs: 'Mover 1,600 yardas. Cuidado con el suelo blando en 219', dependsOn: ['tk-cut1'], equipmentIds: ['eq-336', 'eq-d6'], weather: 'earthwork', critical: true }],
    ['tk-sub', 'crew-exc', 2, 6, 8, 'Proof-roll and trim subgrade, Sta 214 to 222', 'Prueba y afine de subrasante, Est. 214 a 222', 'WB mainline', 'cc-bi-300', { dependsOn: ['tk-cut2'], equipmentIds: ['eq-950', 'eq-wt'], weather: 'earthwork', critical: true }],
    ['tk-cut3', 'crew-exc', 4, 6, 28, 'Cut and haul, Sta 222 to 232', 'Corte y acarreo, Est. 222 a 232', 'WB mainline', 'cc-bi-300', { dependsOn: ['tk-sub'], equipmentIds: ['eq-336', 'eq-d6'], weather: 'earthwork' }],
    ['tk-emb', 'crew-exc', 11, 6, 40, 'Embankment, ramp B', 'Terraplén, rampa B', 'Ramp B', 'cc-bi-300', { dependsOn: ['tk-cut3'], equipmentIds: ['eq-336', 'eq-d6', 'eq-rl'], weather: 'earthwork' }],
    ['tk-wat', 'crew-abc', 0, 6, 7, 'Water and density, EB frontage', 'Agua y densidad, lateral EB', 'EB frontage', 'cc-bi-500', { target: 'Hold 95% density. Text the tech after each pass', targetEs: 'Mantener 95% de densidad. Avisar al técnico en cada pasada', equipmentIds: ['eq-wt', 'eq-rl'] }],
    ['tk-fg', 'crew-abc', 1, 6, 8, 'Fine grade WB shoulder', 'Afine del acotamiento WB', 'WB shoulder', 'cc-bi-500', { target: 'Trim to within half an inch, Sta 200 to 208', targetEs: 'Afinar a media pulgada, Est. 200 a 208', equipmentIds: ['eq-140'], critical: true }],
    ['tk-abc', 'crew-abc', 2, 6, 9, 'Place ABC, WB shoulder', 'Colocar base, acotamiento WB', 'WB shoulder', 'cc-bi-500', { dependsOn: ['tk-fg'], equipmentIds: ['eq-rl'], critical: true }],
    ['tk-saw', 'crew-pave', 0, 6, 8, 'Sawcut and mill tie-ins', 'Corte y fresado de empalmes', 'WB shoulder', 'cc-bi-600', { target: 'Four tie-ins cut, cleaned, and tacked', targetEs: 'Cuatro empalmes cortados, limpios y con liga' }],
    ['tk-pave1', 'crew-pave', 3, 9, 6, 'Pave WB shoulder, Sta 200 to 208', 'Pavimentar acotamiento WB, Est. 200 a 208', 'WB shoulder', 'cc-bi-600', { dependsOn: ['tk-abc', 'tk-saw'], equipmentIds: ['eq-pv'], weather: 'asphalt', critical: true }],
    ['tk-abc2', 'crew-abc', 5, 6, 20, 'ABC, EB frontage Sta 208 to 216', 'Base, lateral EB Est. 208 a 216', 'EB frontage', 'cc-bi-500', { equipmentIds: ['eq-140', 'eq-rl'] }],
    ['tk-pave2', 'crew-pave', 9, 8, 18, 'HMA intermediate lift, EB frontage', 'Capa intermedia HMA, lateral EB', 'EB frontage', 'cc-bi-600', { dependsOn: ['tk-abc2'], equipmentIds: ['eq-pv'], weather: 'asphalt', critical: true }],
    ['tk-lat6', 'crew-pipe', 11, 6, 40, '24 in. RCP, lateral 6 and 7', 'RCP de 24 pulg., laterales 6 y 7', 'WB mainline', 'cc-bi-400', { dependsOn: ['tk-rcp3'], equipmentIds: ['eq-336b'], weather: 'trench' }],
    ['tk-curb', 'crew-str', 9, 6, 40, 'Curb and gutter, ramp A', 'Guarnición, rampa A', 'Ramp A', 'cc-bi-700', { dependsOn: ['tk-hw4p'], weather: 'concrete' }],
    ['tk-abc3', 'crew-abc', 16, 6, 30, 'ABC, ramp B', 'Base, rampa B', 'Ramp B', 'cc-bi-500', { dependsOn: ['tk-emb'], equipmentIds: ['eq-140', 'eq-rl'] }],
    ['tk-pave3', 'crew-pave', 20, 8, 24, 'HMA, ramp B', 'HMA, rampa B', 'Ramp B', 'cc-bi-600', { dependsOn: ['tk-abc3'], equipmentIds: ['eq-pv'], weather: 'asphalt' }],
  ])
  return {
    ...base,
    demoAnchor: anchor,
    usage: seedUsage(17),
    economics: defaultEconomics(24),
    flags: [
      ...seedFlags('job-marana', 101, [
        ['fg-1', 3.2, 'spec', 'high', 'tk-hw3f', 'Rebar is #5 at 12 inches. Sheet S-4 calls for 8 inches on the back face', 'Lupe Cárdenas', 'Day Worker', 'Superintendent', 'Rita Campos', 'acknowledged'],
        ['fg-2', 21, 'safety', 'medium', 'tk-bf5', 'Spoil pile is inside 2 feet of the trench edge', 'Mateo Delgado', 'Day Worker', 'Site Boss', 'Marisol Vega', 'in-progress'],
        ['fg-3', 70, 'spec', 'low', 'tk-lay5', 'Gaskets on the truck are for SDR-26, not SDR-35', 'Andre Walsh', 'Day Worker', 'Site Boss', 'Marisol Vega', 'verified'],
      ]),
      ...seedFlags('job-i10', 104, [['fg-4', 9.5, 'rework', 'medium', 'tk-fg', 'Shoulder trimmed 2 inches low at Sta 203. Needs ABC before paving', 'Ray Whitehorse', 'Day Worker', 'Site Boss', 'Gil Ortega', 'new']]),
    ],
    crews: SONORAN_CREWS,
    tasks: [...marana, ...i10],
    gates: [
      ...seedGates(anchor, 'job-marana', [
        ['gt-1', 'locate', 'Blue Stake locate, Grier Rd Sta 12 to 20', 'BS-2612-04417', 0, 2, 18600, 'Arizona 811', ['tk-lat5', 'tk-rcp1', 'tk-rcp2'], { status: 'confirmed', expires: addWorkdays(anchor, 2) }],
        ['gt-2', 'inspection', 'Headwall 3 pre-pour inspection', 'Town of Marana', 1, 1, 6100, 'D. Pruitt, inspector', ['tk-hw3p'], {}],
        ['gt-3', 'delivery', '36 in. RCP, 240 LF', 'PO 4471, Old Pueblo Precast', 2, 4, 14200, 'Old Pueblo Precast', ['tk-rcp1', 'tk-rcp2'], {}],
        ['gt-4', 'delivery', 'Bedding gravel, 120 TON', 'PO 4478, Cal Portland', 3, 1, 3400, 'Quarry dispatch', ['tk-rcp2'], { rainSensitive: true, status: 'confirmed' }],
        ['gt-5', 'subcontractor', '90T crane rigger and signal person', 'Desert Rigging', 1, 2, 7800, 'Desert Rigging', ['tk-box'], { status: 'confirmed' }],
        ['gt-6', 'inspection', 'Box culvert joint inspection', 'Town of Marana', 6, 2, 4200, 'D. Pruitt, inspector', ['tk-rcp3'], {}],
      ]),
      ...seedGates(anchor, 'job-i10', [
        ['gt-7', 'traffic', 'Night closure traffic-control plan', 'ADOT TCP-118', 3, 5, 21500, 'ADOT District', ['tk-pave1'], {}],
        ['gt-8', 'permit', 'ADOT encroachment permit renewal', 'EP-26-0931', 8, 10, 32000, 'ADOT Permits', ['tk-emb'], {}],
        ['gt-9', 'locate', 'Blue Stake locate, laterals 6 and 7', 'BS-2612-05102', 11, 2, 9800, 'Arizona 811', ['tk-lat6'], {}],
        ['gt-10', 'delivery', 'HMA plant slot, 620 TON', 'Pima Asphalt', 3, 2, 11800, 'Plant scheduler', ['tk-pave1'], { status: 'confirmed' }],
        ['gt-11', 'subcontractor', 'Striping sub, WB shoulder', 'Arrow Striping', 7, 7, 3900, 'Arrow Striping', ['tk-pave1'], {}],
      ]),
    ],
    haulTickets: [
      { id: 'ht-1', jobId: 'job-i10', date: addWorkdays(anchor, -1), material: 'Aggregate base', supplier: 'Cal Portland', invoicedLoads: 42, scaleLoads: 39, invoicedTons: 966, scaleTons: 889, unitPrice: 16.75, status: 'open' },
      { id: 'ht-2', jobId: 'job-i10', date: addWorkdays(anchor, -2), material: 'Export haul', supplier: 'Dos Rios Trucking', invoicedLoads: 64, scaleLoads: 64, invoicedTons: 1408, scaleTons: 1399, unitPrice: 6.4, status: 'matched' },
      { id: 'ht-3', jobId: 'job-marana', date: addWorkdays(anchor, -1), material: 'Bedding gravel', supplier: 'Cal Portland', invoicedLoads: 9, scaleLoads: 8, invoicedTons: 207, scaleTons: 182, unitPrice: 18.4, status: 'open' },
      { id: 'ht-4', jobId: 'job-i10', date: addWorkdays(anchor, -3), material: 'Hot mix asphalt', supplier: 'Pima Asphalt', invoicedLoads: 36, scaleLoads: 36, invoicedTons: 828, scaleTons: 811, unitPrice: 92.4, status: 'open' },
    ],
    savings: [{ id: 'sv-1', key: 'takt:lateral-4', module: 'takt', jobId: 'job-marana', title: 'Lateral 4: 336 in place of the mini', amount: 1840, at: new Date(`${addWorkdays(anchor, -4)}T14:10:00`).toISOString(), detail: 'Dug in 2.5 hrs instead of a projected 8.' }],
    optimizer: {
      ...base.optimizer,
      takt: { ...base.optimizer.takt, taskId: 'tk-lat5' },
      cut: { ...base.optimizer.cut, jobId: 'job-marana' },
      pour: { ...base.optimizer.pour, taskId: 'tk-hw3p' },
      crewload: { ...base.optimizer.crewload, jobId: 'job-marana' },
    },
    actingEmployeeId: 'emp-mateo',
  }
}
