// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { StoreAction } from '../../store/actions'
import type { AppState, SafetyRecord, TimeCardLine } from '../../types'
import type { CrewTask, DistilledField, DistilledKind, FieldValues, TaskStatus, VoiceDecision, VoiceRecord } from '../../typesOps'
import { equipmentHourlyRate } from '../calc'
import { clock, money, shortDate, todayIso, uid, workdayToday } from '../format'
import { fold } from './text'

export const KIND_LABEL: Record<DistilledKind, { en: string; es: string }> = {
  'task-update': { en: 'Task update', es: 'Tarea' },
  hours: { en: 'Hours', es: 'Horas' },
  absence: { en: 'Absence', es: 'Ausencia' },
  'equipment-status': { en: 'Equipment down', es: 'Máquina parada' },
  'equipment-assign': { en: 'Equipment swap', es: 'Cambio de máquina' },
  'material-installed': { en: 'Installed', es: 'Instalado' },
  'material-need': { en: 'Material needed', es: 'Material' },
  delay: { en: 'Weather / delay note', es: 'Clima / retraso' },
  'change-order': { en: 'Change-order evidence', es: 'Orden de cambio' },
  safety: { en: 'Safety report', es: 'Seguridad' },
  diary: { en: 'Daily diary', es: 'Diario' },
  'add-equipment': { en: 'Add equipment', es: 'Agregar máquina' },
  'add-employee': { en: 'Add employee', es: 'Agregar empleado' },
  'create-job': { en: 'Create job', es: 'Crear proyecto' },
  'create-task': { en: 'Create task', es: 'Crear tarea' },
}

export type FieldInput = { key: string; label: string; type: 'text' | 'number' | 'date' | 'task' | 'employee' | 'equipment' | 'crew' | 'choice'; choices?: string[] }

export const FIELD_INPUTS: Record<DistilledKind, FieldInput[]> = {
  'task-update': [
    { key: 'taskId', label: 'Task', type: 'task' },
    { key: 'status', label: 'Status', type: 'choice', choices: ['ready', 'in-progress', 'paused', 'blocked', 'delayed', 'done'] },
    { key: 'delayHrs', label: 'Extra hours', type: 'number' },
    { key: 'reason', label: 'Reason', type: 'text' },
  ],
  hours: [
    { key: 'hours', label: 'Total hours each', type: 'number' },
    { key: 'ot', label: 'Of that, overtime', type: 'number' },
    { key: 'taskId', label: 'Task', type: 'task' },
    { key: 'date', label: 'Date', type: 'date' },
  ],
  absence: [
    { key: 'employeeId', label: 'Employee', type: 'employee' },
    { key: 'reason', label: 'Reason', type: 'text' },
    { key: 'date', label: 'Date', type: 'date' },
  ],
  'equipment-status': [
    { key: 'equipmentId', label: 'Unit', type: 'equipment' },
    { key: 'issue', label: 'Issue', type: 'text' },
  ],
  'equipment-assign': [
    { key: 'equipmentId', label: 'Bring in', type: 'equipment' },
    { key: 'taskId', label: 'Task', type: 'task' },
  ],
  'material-installed': [
    { key: 'qty', label: 'Quantity', type: 'number' },
    { key: 'unit', label: 'Unit', type: 'text' },
    { key: 'material', label: 'Item', type: 'text' },
    { key: 'taskId', label: 'Task', type: 'task' },
  ],
  'material-need': [
    { key: 'item', label: 'Item', type: 'text' },
    { key: 'qty', label: 'Quantity', type: 'number' },
    { key: 'unit', label: 'Unit', type: 'choice', choices: ['EA', 'CY', 'TON', 'LOADS', 'LF'] },
    { key: 'needBy', label: 'Need by', type: 'date' },
    { key: 'needHour', label: 'Hour (24h)', type: 'number' },
  ],
  delay: [{ key: 'note', label: 'Note', type: 'text' }],
  'change-order': [
    { key: 'title', label: 'Title', type: 'text' },
    { key: 'amount', label: 'Estimate $', type: 'number' },
    { key: 'people', label: 'People', type: 'number' },
    { key: 'hours', label: 'Hours', type: 'number' },
    { key: 'directedBy', label: 'Directed by', type: 'text' },
  ],
  safety: [
    { key: 'kind', label: 'Kind', type: 'choice', choices: ['Near Miss', 'Incident'] },
    { key: 'topic', label: 'Topic', type: 'text' },
    { key: 'severity', label: 'Severity', type: 'choice', choices: ['Low', 'Medium', 'High'] },
  ],
  diary: [{ key: 'note', label: 'Note', type: 'text' }],
  'add-equipment': [
    { key: 'code', label: 'Unit #', type: 'text' },
    { key: 'name', label: 'Make / model', type: 'text' },
    { key: 'klass', label: 'Class', type: 'text' },
    { key: 'hourMeter', label: 'Hour meter', type: 'number' },
    { key: 'hourlyRate', label: '$/hr', type: 'number' },
  ],
  'add-employee': [
    { key: 'name', label: 'Name', type: 'text' },
    { key: 'role', label: 'Role', type: 'choice', choices: ['Foreman', 'Operator', 'Laborer', 'Driver', 'Superintendent', 'Other'] },
  ],
  'create-job': [
    { key: 'name', label: 'Job name', type: 'text' },
    { key: 'owner', label: 'Owner', type: 'text' },
    { key: 'contractValue', label: 'Contract $', type: 'number' },
  ],
  'create-task': [
    { key: 'title', label: 'Task', type: 'text' },
    { key: 'crewId', label: 'Crew', type: 'crew' },
    { key: 'date', label: 'Date', type: 'date' },
    { key: 'hours', label: 'Hours', type: 'number' },
  ],
}

export function summarize(kind: DistilledKind, v: FieldValues, state: AppState): string {
  const task = (id: unknown) => state.tasks.find((row) => row.id === id)?.title ?? 'no task'
  const person = (id: unknown) => state.rateBook.employees.find((row) => row.id === id)?.name ?? 'someone'
  const unit = (id: unknown) => state.equipment.find((row) => row.id === id)?.code ?? 'unit'
  switch (kind) {
    case 'task-update':
      if (v.date) return `Move "${task(v.taskId)}" to ${shortDate(String(v.date))}, ${clock(Number(v.startHour))}`
      if (v.status === 'delayed') return `"${task(v.taskId)}" runs ${v.delayHrs} hrs long: ${v.reason}`
      return `"${task(v.taskId)}" is ${String(v.status).replace('-', ' ')}`
    case 'hours': {
      const who = v.employeeId ? person(v.employeeId) : String(v.people ?? '').split(',').filter(Boolean).map((id) => person(id).split(' ')[0]).join(', ')
      return `${who}: ${v.hours} hrs${Number(v.ot) > 0 ? `, ${v.ot} of them OT` : ''}${v.equipmentId ? ` on ${unit(v.equipmentId)}` : ''}`
    }
    case 'absence':
      return `${person(v.employeeId)} out: ${v.reason}`
    case 'equipment-status':
      return `Tag out ${unit(v.equipmentId)} and open a work order: ${v.issue}`
    case 'equipment-assign':
      return `Send ${unit(v.equipmentId)} to "${task(v.taskId)}"${v.replaceId ? ` in place of ${unit(v.replaceId)}` : ''}`
    case 'material-installed':
      return `${v.qty} ${v.unit} ${String(v.material).toLowerCase()}${v.sizeIn ? `, ${v.sizeIn} in.` : ''}${v.sticks ? ` (${v.sticks} sticks)` : ''}`
    case 'material-need':
      return `${v.qty} ${v.unit} ${v.item} by ${shortDate(String(v.needBy))}, ${clock(Number(v.needHour))}`
    case 'delay':
      return `${v.cause}: ${v.note}`
    case 'change-order':
      return `${v.title}. ${v.people} people for ${v.hours} hrs, about ${money(Number(v.amount))}`
    case 'safety':
      return `${v.kind}: ${v.topic} (${v.severity})`
    case 'diary':
      return String(v.note)
    case 'add-equipment':
      return `${v.code || 'Unit # needed'} · ${v.name}, ${Number(v.hourMeter).toLocaleString('en-US')} hrs, $${v.hourlyRate}/hr`
    case 'add-employee':
      return `${v.name} as ${v.role}`
    case 'create-job':
      return `${v.name}${v.owner ? ` for ${v.owner}` : ''}, ${money(Number(v.contractValue))}`
    case 'create-task':
      return `${v.title} · ${state.crews.find((row) => row.id === v.crewId)?.name ?? 'crew'}, ${shortDate(String(v.date))}, ${v.hours} hrs`
  }
}

const STATUS_ES: Record<string, string> = { ready: 'lista', 'in-progress': 'en proceso', paused: 'en pausa', blocked: 'detenida', delayed: 'atrasada', done: 'terminada' }
const REASON_ES: Record<string, string> = {
  'Caliche slower than booked': 'el caliche va más lento de lo programado',
  'Unmarked utility conflict': 'servicio sin marcar',
  Weather: 'clima',
  'Waiting on material or trade': 'esperando material',
  'Reported from the field': 'reportado en campo',
  Sick: 'enfermo',
  'No show': 'no vino',
}

/** Same summary in Spanish, for a worker reviewing their own note. */
export function summarizeEs(kind: DistilledKind, v: FieldValues, state: AppState): string {
  const task = (id: unknown) => state.tasks.find((row) => row.id === id)?.titleEs ?? 'sin tarea'
  const person = (id: unknown) => state.rateBook.employees.find((row) => row.id === id)?.name ?? 'alguien'
  const unit = (id: unknown) => state.equipment.find((row) => row.id === id)?.code ?? 'máquina'
  const day = (iso: unknown) => shortDate(String(iso), 'es-MX')
  const why = (text: unknown) => REASON_ES[String(text)] ?? String(text)
  switch (kind) {
    case 'task-update':
      if (v.date) return `Mover "${task(v.taskId)}" a ${day(v.date)}, ${clock(Number(v.startHour))}`
      if (v.status === 'delayed') return `"${task(v.taskId)}" tarda ${v.delayHrs} hrs más: ${why(v.reason)}`
      return `"${task(v.taskId)}": ${STATUS_ES[String(v.status)] ?? v.status}`
    case 'hours': {
      const who = v.employeeId ? person(v.employeeId) : String(v.people ?? '').split(',').filter(Boolean).map((id) => person(id).split(' ')[0]).join(', ')
      return `${who}: ${v.hours} hrs${Number(v.ot) > 0 ? `, ${v.ot} de tiempo extra` : ''}${v.equipmentId ? ` en ${unit(v.equipmentId)}` : ''}`
    }
    case 'absence':
      return `${person(v.employeeId)} faltó: ${why(v.reason)}`
    case 'equipment-status':
      return `Poner ${unit(v.equipmentId)} fuera de servicio y abrir orden de taller`
    case 'equipment-assign':
      return `Mandar ${unit(v.equipmentId)} a "${task(v.taskId)}"${v.replaceId ? ` en lugar de ${unit(v.replaceId)}` : ''}`
    case 'material-installed':
      return `${v.qty} ${v.unit === 'LF' ? 'pies' : v.unit} de ${{ Trench: 'zanja', Pipe: 'tubería' }[String(v.material)] ?? String(v.material).toLowerCase()}${v.sizeIn ? `, ${v.sizeIn} pulg.` : ''}${v.sticks ? ` (${v.sticks} tramos)` : ''}`
    case 'material-need':
      return `${v.qty} ${{ CY: 'yardas', TON: 'toneladas', LOADS: 'viajes', EA: 'pzas' }[String(v.unit)] ?? v.unit} de ${{ 'Bedding gravel': 'grava', 'Pipe couplings': 'coples' }[String(v.item)] ?? v.item}, para ${day(v.needBy)}, ${clock(Number(v.needHour))}`
    case 'delay':
      return `Clima: ${v.note}`
    case 'change-order':
      return `Trabajo extra: ${v.people} personas por ${v.hours} hrs`
    case 'safety':
      return `${v.kind === 'Incident' ? 'Incidente' : 'Casi accidente'}: ${{ 'Utility strike': 'golpe a servicio enterrado', 'Close call': 'susto' }[String(v.topic)] ?? v.topic}`
    default:
      return summarize(kind, v, state)
  }
}

export function pendingFlags(record: VoiceRecord, fieldId: string) {
  const settled = new Set(record.resolutions.map((row) => row.flagId))
  return record.flags.filter((flag) => flag.confirm && !settled.has(flag.id) && flag.links.some((link) => link.fieldId === fieldId))
}

/** Proposal values with every confirmed flag applied. The stored proposal itself never changes. */
export function currentValues(record: VoiceRecord, field: DistilledField): FieldValues {
  const values = { ...field.values }
  for (const row of record.resolutions) {
    const flag = record.flags.find((item) => item.id === row.flagId)
    for (const link of flag?.links ?? []) if (link.fieldId === field.id) values[link.key] = row.value
  }
  if (field.kind === 'material-installed' && values.sticks && values.sticks !== field.values.sticks) values.qty = Number(values.sticks) * 20
  if (field.kind === 'change-order') {
    // Keep the estimate in step when the head count, hours, or yards were corrected.
    const ratio = (key: string) => (Number(field.values[key]) > 0 ? Number(values[key]) / Number(field.values[key]) : 1)
    const scale = ratio('people') * ratio('hours')
    if (scale !== 1) values.amount = Math.round((Number(values.amount) * scale) / 10) * 10
  }
  return values
}

export function decisionFor(record: VoiceRecord, fieldId: string): VoiceDecision | undefined {
  return record.decisions.filter((row) => row.fieldId === fieldId).pop()
}

export function openFields(record: VoiceRecord): DistilledField[] {
  return record.distilledFields.filter((field) => !decisionFor(record, field.id))
}

function costCodeFor(state: AppState, jobId: string, task: CrewTask | undefined): string {
  const job = state.jobs.find((row) => row.id === jobId)
  return job?.costCodes.find((row) => row.id === task?.costCodeId)?.id ?? job?.costCodes[0]?.id ?? ''
}

export function newTask(partial: Partial<CrewTask> & Pick<CrewTask, 'jobId' | 'title' | 'crewId' | 'date' | 'hours'>): CrewTask {
  return {
    id: uid('tk'),
    titleEs: partial.title,
    target: 'Confirm the target with your site boss',
    targetEs: 'Confirma la meta con tu mayordomo',
    zone: 'Main',
    costCodeId: '',
    startHour: 6,
    status: 'ready',
    delayHrs: 0,
    delayReason: '',
    dependsOn: [],
    equipmentIds: [],
    weather: 'none',
    critical: false,
    ...partial,
  }
}

export interface Applied {
  actions: StoreAction[]
  ref: string
}

/** Turn an approved proposal into the same actions the forms dispatch. Returns an error string when it cannot post yet. */
export function applyField(state: AppState, record: VoiceRecord, field: DistilledField, v: FieldValues): Applied | string {
  const task = state.tasks.find((row) => row.id === v.taskId)
  const jobId = task?.jobId ?? record.jobId
  const source = `Voice ${record.id}, ${new Date(record.timestampIso).toLocaleString('en-US')}`
  const note = (text: string): StoreAction => ({
    type: 'saveFieldNote',
    note: { id: uid('fn'), jobId, date: todayIso(), author: record.authorName, weather: '', notes: `${text} [${source}]` },
  })
  const needJob = 'Add or select a job first'

  switch (field.kind) {
    case 'task-update': {
      if (!task) return 'Pick a task'
      if (v.date) {
        return {
          actions: [{ type: 'patchTask', id: task.id, patch: { date: String(v.date), startHour: Number(v.startHour), status: 'ready', delayReason: String(v.reason) }, reason: 'moved by voice' }],
          ref: task.title,
        }
      }
      const status = String(v.status) as TaskStatus
      const actions: StoreAction[] = []
      if (Number(v.delayHrs) !== task.delayHrs || status === 'blocked' || status === 'delayed') {
        actions.push({ type: 'patchTask', id: task.id, patch: { delayHrs: Math.max(0, Number(v.delayHrs)), delayReason: String(v.reason), status }, reason: `${v.delayHrs} hrs, ${v.reason}` })
      } else {
        actions.push({ type: 'setTaskStatus', id: task.id, status, at: record.timestampIso })
      }
      return { actions, ref: task.title }
    }
    case 'hours': {
      const costCodeId = costCodeFor(state, jobId, task)
      if (!costCodeId) return needJob
      const ids = v.employeeId ? [String(v.employeeId)] : String(v.people ?? '').split(',').filter(Boolean)
      const unit = state.equipment.find((row) => row.id === v.equipmentId)
      const total = Number(v.hours)
      const ot = Math.min(total, Math.max(0, Number(v.ot)))
      const lines: TimeCardLine[] = ids.map((id) => {
        const employee = state.rateBook.employees.find((row) => row.id === id)
        const klass = state.rateBook.laborClasses.find((row) => row.id === employee?.laborClassId)
        return {
          id: uid('tl'),
          costCodeId,
          employeeId: id,
          laborClassId: klass?.id ?? '',
          regularHrs: total - ot,
          otHrs: ot,
          dtHrs: 0,
          equipmentId: unit?.id ?? '',
          equipHrs: unit ? total : 0,
          qtyInstalled: 0,
          laborRate: klass?.baseRate ?? 30,
          burdenPct: klass?.burdenPct ?? 35,
          equipRate: unit ? equipmentHourlyRate(unit) : 0,
        }
      })
      if (!lines.length) return 'Pick who worked'
      const id = uid('tc')
      return {
        actions: [
          {
            type: 'saveTimecard',
            card: { id, jobId, date: String(v.date), foreman: record.authorName, weather: '', shift: 'Day', diary: `Posted from ${source}`, crewSize: lines.length, laborRate: 32, burdenPct: 36, equipRate: 0, lines },
          },
        ],
        ref: `Timecard ${v.date}`,
      }
    }
    case 'absence': {
      const name = state.rateBook.employees.find((row) => row.id === v.employeeId)?.name
      if (!name) return 'Pick the employee'
      return { actions: [note(`Absent: ${name} (${v.reason}) on ${v.date}`)], ref: 'Daily diary' }
    }
    case 'equipment-status': {
      const unit = state.equipment.find((row) => row.id === v.equipmentId)
      if (!unit) return 'Pick the unit'
      const number = `WO-${4400 + state.workOrders.length + 1}`
      return {
        actions: [
          { type: 'updateEquipment', id: unit.id, patch: { status: 'Down' } },
          { type: 'saveWorkOrder', order: { id: uid('wo'), equipmentId: unit.id, number, description: `${v.issue} [${source}]`, priority: 'High', status: 'Open', opened: todayIso(), hours: 0, partsCost: 0, laborCost: 0, isPm: false } },
        ],
        ref: number,
      }
    }
    case 'equipment-assign': {
      if (!task) return 'Pick a task'
      const unit = state.equipment.find((row) => row.id === v.equipmentId)
      if (!unit) return 'Pick the unit'
      const keep = task.equipmentIds.filter((id) => id !== v.replaceId && id !== unit.id)
      return { actions: [{ type: 'patchTask', id: task.id, patch: { equipmentIds: [unit.id, ...keep] }, reason: `${unit.code} assigned by voice` }], ref: task.title }
    }
    case 'material-installed': {
      const costCodeId = costCodeFor(state, jobId, task)
      if (!costCodeId) return needJob
      return {
        actions: [
          {
            type: 'saveTimecard',
            card: {
              id: uid('tc'), jobId, date: todayIso(), foreman: record.authorName, weather: '', shift: 'Day', diary: `Installed ${v.qty} ${v.unit} ${v.material} [${source}]`, crewSize: 0, laborRate: 0, burdenPct: 0, equipRate: 0,
              lines: [{ id: uid('tl'), costCodeId, employeeId: '', laborClassId: '', regularHrs: 0, otHrs: 0, dtHrs: 0, equipmentId: '', equipHrs: 0, qtyInstalled: Number(v.qty), laborRate: 0, burdenPct: 0, equipRate: 0 }],
            },
          },
        ],
        ref: 'Production quantity',
      }
    }
    case 'material-need':
      return {
        actions: [
          {
            type: 'addGate',
            gate: {
              id: uid('gt'), jobId, taskIds: task ? [task.id] : [], kind: 'delivery', title: `${v.qty} ${v.unit} ${v.item}`, ref: `Needed ${clock(Number(v.needHour))}, voice request`, needBy: String(v.needBy), leadDays: 1, status: 'open',
              rainSensitive: /gravel|grava|sand/i.test(String(v.item)), exposure: 2400, contact: record.authorName,
            },
          },
        ],
        ref: 'Readiness gate',
      }
    case 'delay':
    case 'diary':
      if (!jobId) return needJob
      return { actions: [note(field.kind === 'delay' ? `${v.cause}: ${v.note}` : String(v.note))], ref: 'Daily diary' }
    case 'change-order': {
      const job = state.jobs.find((row) => row.id === jobId)
      if (!job) return needJob
      const number = `PCO-${String(state.changeOrders.filter((row) => row.jobId === job.id).length + 20).padStart(3, '0')}`
      return {
        actions: [
          {
            type: 'addChangeOrder',
            order: {
              id: uid('pco'), jobId: job.id, number, title: String(v.title), costCodeId: costCodeFor(state, job.id, task), amount: Number(v.amount), status: 'Draft', tm: true, voiceId: record.id,
              notes: `Directed by: ${v.directedBy}. ${v.people} people, ${v.hours} hrs. Quote: "${record.rawTranscript}" (${source})`,
            },
          },
        ],
        ref: number,
      }
    }
    case 'safety': {
      if (!jobId) return needJob
      const entry: SafetyRecord = {
        id: uid('sf'), jobId, date: todayIso(), kind: v.kind === 'Incident' ? 'Incident' : 'Near Miss', status: 'Open', topic: String(v.topic), foreman: record.authorName, crewSigned: 0, crewSize: 0, attendees: [], hazards: '', notes: `${record.rawTranscript} [${source}]`,
        severity: v.severity === 'High' || v.severity === 'Low' ? v.severity : 'Medium',
      }
      return { actions: [{ type: 'saveSafety', record: entry }], ref: 'Safety log' }
    }
    case 'add-equipment': {
      const code = String(v.code).trim()
      if (!code) return 'Unit # is required'
      if (state.equipment.some((row) => fold(row.code) === fold(code))) return `${code} is already on the roster`
      const rate = Number(v.hourlyRate)
      return {
        actions: [
          {
            type: 'saveEquipment',
            unit: { id: uid('eq'), code, name: String(v.name), makeModel: String(v.name), klass: String(v.klass), hourMeter: Number(v.hourMeter), mileMeter: 0, pmInterval: 250, lastPmHours: Number(v.hourMeter), hourlyRate: rate, status: 'Active', assignedJobId: null, preTrip: 'Due', ownershipRate: Math.round(rate * 0.58), operatingRate: rate - Math.round(rate * 0.58) },
          },
        ],
        ref: code,
      }
    }
    case 'add-employee': {
      const name = String(v.name).trim()
      if (!name) return 'Name is required'
      if (state.rateBook.employees.some((row) => fold(row.name) === fold(name))) return `${name} is already on the crew list`
      const role = String(v.role)
      return {
        actions: [
          {
            type: 'saveEmployee',
            row: { id: uid('emp'), name, laborClassId: String(v.laborClassId ?? ''), role: role === 'Foreman' || role === 'Operator' || role === 'Driver' || role === 'Superintendent' || role === 'Other' ? role : 'Laborer', active: true, lang: v.lang === 'es' ? 'es' : 'en' },
          },
        ],
        ref: name,
      }
    }
    case 'create-job': {
      if (!String(v.name).trim()) return 'Job name is required'
      const number = `JOB-${String(state.jobs.length + 100).padStart(4, '0')}`
      return {
        actions: [{ type: 'createJob', job: { id: uid('job'), number, name: String(v.name), owner: String(v.owner), location: state.company.location, contractValue: Number(v.contractValue), startDate: todayIso(), status: 'Active', costCodes: [] } }],
        ref: number,
      }
    }
    case 'create-task': {
      const target = record.jobId || state.jobs[0]?.id
      if (!target) return needJob
      return { actions: [{ type: 'saveTask', task: newTask({ jobId: target, title: String(v.title), crewId: String(v.crewId), date: String(v.date || workdayToday()), hours: Number(v.hours) }) }], ref: String(v.title) }
    }
  }
}
