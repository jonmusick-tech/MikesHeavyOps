import { initialsFromName } from '../data/defaults'
import { createBlankState } from '../data/seed'
import { createSeedRateBook } from '../data/rateBook'
import { defaultEnabledModules } from '../modules/registry'
import type { AppState, Employee, Equipment, RateBook } from '../types'
import type { Crew } from '../typesOps'
import { defaultEconomics } from './economics'
import { uid } from './format'
import { distill } from './voice/distill'

export const RATE_PRESETS: { id: string; label: string; detail: string; factor: number; materials: RegExp }[] = [
  { id: 'civil', label: 'Heavy civil / DOT', detail: 'Full crew classes, big iron, paving and structures', factor: 1, materials: /./ },
  { id: 'utility', label: 'Utility / underground', detail: 'Pipe crews, mid-size iron, bedding and backfill', factor: 0.95, materials: /PVC|RCP|BED|ABC|DUMP|CON/ },
  { id: 'earthwork', label: 'Earthwork / site prep', detail: 'Operators and drivers, dozers, rollers, base', factor: 0.93, materials: /ABC|BED|RR|DUMP/ },
]

export interface RosterDraft {
  employees: { name: string; role: Employee['role']; lang: 'en' | 'es' }[]
  equipment: { code: string; name: string; klass: string; hourMeter: number; hourlyRate: number }[]
  rejected: string[]
}

const ROLES: [RegExp, Employee['role']][] = [
  [/foreman|mayordomo/i, 'Foreman'],
  [/operator|operador/i, 'Operator'],
  [/driver|chofer/i, 'Driver'],
  [/super/i, 'Superintendent'],
  [/labor|pipe|finisher|pe[oó]n|hand/i, 'Laborer'],
]

const klassOf = (name: string): string =>
  (
    [
      [/mini|30[3-6]\b/i, 'Mini Excavator'],
      [/excavator|3[2-4]\d\b/i, 'Excavator'],
      [/dozer|\bd[5-9]\b/i, 'Dozer'],
      [/backhoe|4[12]0\b/i, 'Backhoe'],
      [/loader|950|938/i, 'Loader'],
      [/grader|140\b/i, 'Grader'],
      [/roller|compactor/i, 'Roller'],
      [/truck/i, 'Truck'],
      [/crane/i, 'Crane'],
    ] as [RegExp, string][]
  ).find(([re]) => re.test(name))?.[1] ?? 'Equipment'

/**
 * Reads pasted CSV or dictated sentences. CSV rows are `person, name, role[, es]` or `unit, code, name, hours, rate`.
 * Anything else goes through the same distiller the voice notes use.
 */
export function parseRoster(text: string): RosterDraft {
  const draft: RosterDraft = { employees: [], equipment: [], rejected: [] }
  const spoken: string[] = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || /^(type|kind)\s*,/i.test(line)) continue
    const cells = line.split(/,|\t/).map((cell) => cell.trim())
    if (/^(person|employee|empleado)$/i.test(cells[0]) && cells[1]) {
      draft.employees.push({ name: cells[1], role: ROLES.find(([re]) => re.test(cells[2] ?? ''))?.[1] ?? 'Laborer', lang: /^(es|spanish|espa[nñ]ol)$/i.test(cells[3] ?? '') ? 'es' : 'en' })
    } else if (/^(unit|equipment|m[aá]quina)$/i.test(cells[0]) && cells[1] && cells[2]) {
      draft.equipment.push({ code: cells[1], name: cells[2], klass: klassOf(cells[2]), hourMeter: Number(cells[3]) || 0, hourlyRate: Number(cells[4]) || 0 })
    } else {
      spoken.push(line)
    }
  }
  if (spoken.length) {
    const result = distill({ transcript: spoken.join('. '), state: createBlankState(), jobId: '', taskId: '', authorId: '' })
    const before = draft.employees.length + draft.equipment.length
    for (const field of result.fields) {
      const v = field.values
      if (field.kind === 'add-employee') draft.employees.push({ name: String(v.name), role: String(v.role) as Employee['role'], lang: v.lang === 'es' ? 'es' : 'en' })
      if (field.kind === 'add-equipment') draft.equipment.push({ code: String(v.code) || `U-${draft.equipment.length + 1}`, name: String(v.name), klass: String(v.klass), hourMeter: Number(v.hourMeter), hourlyRate: Number(v.hourlyRate) })
    }
    if (draft.employees.length + draft.equipment.length === before) draft.rejected.push(...spoken)
  }
  return draft
}

export interface NewClient {
  name: string
  city: string
  lat: number
  lon: number
  accent: string
  preset: string
  roster: RosterDraft
  modules: Record<string, boolean>
}

function rateBookFor(preset: string): RateBook {
  const row = RATE_PRESETS.find((item) => item.id === preset) ?? RATE_PRESETS[0]
  const book = createSeedRateBook()
  return {
    laborClasses: book.laborClasses.map((item) => ({ ...item, baseRate: Math.round(item.baseRate * row.factor * 4) / 4 })),
    employees: [],
    equipmentClasses: book.equipmentClasses,
    materials: book.materials.filter((item) => row.materials.test(item.code)),
    subcontractors: [],
  }
}

/** A clean workspace with nothing carried over from any other tenant. */
export function buildClient(input: NewClient): AppState {
  const blank = createBlankState()
  const rateBook = rateBookFor(input.preset)
  const classFor = (role: Employee['role']) =>
    rateBook.laborClasses.find((row) => (role === 'Foreman' ? /foreman/i : role === 'Operator' ? /operator/i : role === 'Driver' ? /driver/i : role === 'Superintendent' ? /super/i : /laborer/i).test(row.name))?.id ?? rateBook.laborClasses[0]?.id ?? ''
  rateBook.employees = input.roster.employees.map((row) => ({ id: uid('emp'), name: row.name, role: row.role, laborClassId: classFor(row.role), active: true, lang: row.lang, weekHours: 0, daysStraight: 0 }))
  const equipment: Equipment[] = input.roster.equipment.map((row) => {
    const own = Math.round(row.hourlyRate * 0.58)
    return { id: uid('eq'), code: row.code, name: row.name, makeModel: row.name, klass: row.klass, hourMeter: row.hourMeter, mileMeter: 0, pmInterval: 250, lastPmHours: row.hourMeter, hourlyRate: row.hourlyRate, status: 'Active', assignedJobId: null, preTrip: 'Due', ownershipRate: own, operatingRate: row.hourlyRate - own }
  })
  const foremen = rateBook.employees.filter((row) => row.role === 'Foreman')
  const others = rateBook.employees.filter((row) => row.role !== 'Foreman' && row.role !== 'Superintendent')
  const colors = ['#1f6fb2', '#b86e00', '#1f7a4d', '#6b4fa3']
  const crews: Crew[] = (foremen.length ? foremen : others.slice(0, 1)).map((lead, i, all) => ({
    id: uid('crew'), code: `CREW-${String(i + 1).padStart(2, '0')}`, name: `${lead.name.split(' ').pop()} crew`, nameEs: `Cuadrilla ${lead.name.split(' ').pop()}`, foremanId: lead.id, memberIds: others.filter((_, n) => n % all.length === i && others[n].id !== lead.id).map((row) => row.id), color: colors[i % colors.length],
  }))
  return {
    ...blank,
    company: { ...blank.company, name: input.name.trim(), city: input.city, location: input.city, initials: initialsFromName(input.name), accent: input.accent, lat: input.lat, lon: input.lon },
    rateBook,
    equipment,
    crews,
    enabledModules: { ...defaultEnabledModules(), ...input.modules },
    economics: defaultEconomics(Math.max(5, rateBook.employees.length)),
    actingEmployeeId: others[0]?.id ?? foremen[0]?.id ?? '',
    previewRole: 'Admin',
  }
}
