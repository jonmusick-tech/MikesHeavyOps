// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState, Employee } from '../../types'
import type { CrewTask, DetectedLang, DistilledField, DistilledKind, FieldValues, FlagOption, TranscriptFlag } from '../../typesOps'
import { equipmentHourlyRate } from '../calc'
import { crewMembers, crewOf, loadedRate } from '../crew'
import { addWorkdays, workdayToday } from '../format'
import { detectLang, GLOSSARY, gloss, SOUND_ALIKES } from './lexicon'
import { matchEquipment, matchPeople, rankTasks, type Match } from './match'
import { findNumbers, soundsLike, withDigits } from './numbers'
import { fold } from './text'

export interface DistillInput {
  transcript: string
  state: AppState
  jobId: string
  taskId: string
  authorId: string
}

export interface DistillResult {
  detectedLang: DetectedLang
  pairedEnglish: string
  pairedSpanish: string
  flags: TranscriptFlag[]
  fields: DistilledField[]
}

const N = '(\\d+(?:\\.\\d+)?)'
const HOURS = '(?:hours?|hrs?|horas?)'
const CONFIRM_BELOW = 0.92
const STICK_FT = 20

export const EMPLOYEE_ROLES: Employee['role'][] = ['Foreman', 'Operator', 'Laborer', 'Driver', 'Superintendent', 'Other']

const ROLE_WORDS: [RegExp, Employee['role'], RegExp][] = [
  [/operator|operador/, 'Operator', /operator/i],
  [/foreman|mayordomo|capataz|supervisor/, 'Foreman', /foreman/i],
  [/pipe ?layer|tubero/, 'Laborer', /pipe/i],
  [/finisher|albanil|concretero/, 'Laborer', /finisher/i],
  [/driver|chofer/, 'Driver', /driver/i],
  [/labou?rer|peon|ayudante|obrero|hand\b/, 'Laborer', /laborer/i],
]

const EQUIP_WORDS: [RegExp, string][] = [
  [/mini[- ]?(?:ex|excavator|excavadora)/, 'Mini Excavator'],
  [/excavator|excavadora/, 'Excavator'],
  [/dozer|bulldozer/, 'Dozer'],
  [/backhoe|retroexcavadora|retro/, 'Backhoe'],
  [/loader|cargador/, 'Loader'],
  [/grader|motoconformadora/, 'Grader'],
  [/roller|compactor|compactadora|rodillo/, 'Roller'],
  [/truck|camion|pipa/, 'Truck'],
  [/crane|grua/, 'Crane'],
]

function titleCase(text: string): string {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/(^|\s)(\p{L}+)/gu, (_, gap: string, word: string) => gap + (gap && /^(of|and|the|for|de|del|la|y)$/.test(word) ? word : word[0].toUpperCase() + word.slice(1)))
}

/** Same words as the raw transcript with likely mishearings swapped and numbers as digits. Used only for matching. */
function normalize(folded: string): string {
  let text = folded
  for (const row of SOUND_ALIKES) {
    if (row.near.test(folded)) text = text.replace(row.heard, row.meant)
  }
  // "Dos horas y media" puts the half after the unit.
  return withDigits(text).replace(/(\d+) (horas?|hours?) (?:y media|and a half)\b/g, (_, n: string, unit: string) => `${Number(n) + 0.5} ${unit}`)
}

function hourOf(text: string): { hour: number; stated: boolean } | null {
  const match = text.match(new RegExp(`(?:till|until|at|by|before|around|antes de las?|a las?|para las?)\\s+${N}(?::(\\d\\d))?\\s*(a\\.?m\\.?|p\\.?m\\.?|de la manana|de la tarde)?`))
  if (!match) return null
  let hour = Number(match[1])
  if (hour > 12 || hour === 0) return null
  const tag = match[3] ?? ''
  if (/^p|tarde/.test(tag) && hour < 12) hour += 12
  // Crews start early, so an unlabeled 5 to 11 reads as morning.
  else if (!tag && hour < 5) hour += 12
  return { hour, stated: Boolean(tag) }
}

const TOMORROW = /\btomorrow\b|(?<!(?:la|esta|de) )\bmanana\b/

export function distill(input: DistillInput): DistillResult {
  const { transcript: raw, state } = input
  const folded = fold(raw)
  const text = normalize(folded)
  const lang = detectLang(folded)
  const spanish = lang !== 'en'
  const today = workdayToday()
  const flags: TranscriptFlag[] = []
  const fields: DistilledField[] = []
  let nextFlag = 1
  const addField = (kind: DistilledKind, confidence: number, values: FieldValues): DistilledField => {
    const field = { id: `f${fields.length + 1}`, kind, confidence, values }
    fields.push(field)
    return field
  }
  const addFlag = (flag: Omit<TranscriptFlag, 'id'>) => {
    flags.push({ ...flag, id: `x${nextFlag++}` })
  }

  const author = state.rateBook.employees.find((row) => row.id === input.authorId)
  const crew = crewOf(state, input.authorId)
  const jobTasks = state.tasks.filter((row) => row.jobId === input.jobId && row.status !== 'done')
  const near = (jobTasks.length ? jobTasks : state.tasks).filter((row) => row.date >= addWorkdays(today, -2) && row.date <= addWorkdays(today, 6))
  const ranked = rankTasks(near, text)
  const given = state.tasks.find((row) => row.id === input.taskId)
  const best = ranked[0]
  const said = best && best.score >= 0.34 ? best : undefined
  const task: CrewTask | undefined = given ?? said?.task ?? near.find((row) => row.crewId === crew?.id && row.date === today) ?? near.find((row) => row.date === today)
  const taskSure = Boolean(given) || (said ? said.score >= 0.6 && said.score - (ranked[1]?.score ?? 0) > 0.12 : false)

  const people = matchPeople(state, raw)
  const units = matchEquipment(state, raw, task?.equipmentIds)
  const slice = (from: number, to: number) => normalize(folded.slice(from, Math.max(from, to)))
  const after = (match: Match, list: Match[], size: number) => {
    const next = list.find((row) => row.start >= match.end)
    const stop = folded.slice(match.end).search(/[.!?;]/)
    return slice(match.end, Math.min(match.end + size, next?.start ?? Infinity, stop >= 0 ? match.end + stop : Infinity))
  }

  // ---- Onboarding -------------------------------------------------------
  const ADD = '(?:add|register|set up|agrega(?:r)?|anade|registra|da de alta)'
  const equipWord = EQUIP_WORDS.map(([re]) => re.source).join('|')
  let onboarding = false
  for (const match of text.matchAll(new RegExp(`\\b${ADD}\\s+(?:al?\\s+|an?\\s+|una?\\s+|the\\s+)?(?:new\\s+|nuev[oa]\\s+)?(${equipWord})\\b([^.]*)`, 'g'))) {
    onboarding = true
    const rest = match[2]
    const code = rest.match(/(?:unit|number|numero|unidad|no\.?)\s*(?:number|numero|is|es)?\s*([a-z]{1,4}[- ]?\d{1,4}[a-z]?)\b/)
    const meter = rest.match(new RegExp(`(?:hour meter|meter|horometro)\\s*(?:is|at|de|en)?\\s*${N}`)) ?? rest.match(new RegExp(`(?:with|con)\\s+${N}\\s*${HOURS}`))
    const rate = rest.match(new RegExp(`(?:at|rate|a|tarifa)\\s*(?:of|is|de)?\\s*\\$?${N}\\s*(?:dollars?|bucks|dolares)?\\s*(?:an?|per|la|por)\\s*(?:hour|hora)`))
    const name = rest.split(/,| unit\b| number\b| numero\b| hour meter\b| with\b| con\b| at\b/)[0]
    const klass = EQUIP_WORDS.find(([re]) => new RegExp(`^(?:${re.source})$`).test(match[1]))?.[1] ?? 'Equipment'
    addField('add-equipment', code && rate ? 0.93 : 0.74, {
      code: code ? code[1].toUpperCase().replace(' ', '-') : '',
      name: titleCase(name) || klass,
      klass,
      hourMeter: meter ? Number(meter[1]) : 0,
      hourlyRate: rate ? Number(rate[1]) : 0,
    })
  }
  const roleWord = ROLE_WORDS.map(([re]) => re.source).join('|')
  for (const match of text.matchAll(new RegExp(`\\b(?:${ADD}|hire|contrata)\\s+(?:al?\\s+|an?\\s+|un\\s+)?(?:new\\s+|nuevo\\s+)?(?:employee|worker|hand|empleado|trabajador)?\\s*([a-z' ]{4,40}?)\\s+(?:as|como)\\s+(?:an?\\s+|un\\s+|una\\s+)?(${roleWord})`, 'g'))) {
    onboarding = true
    const at = folded.indexOf(match[1].trim())
    const spoken = at >= 0 ? raw.slice(at, at + match[1].trim().length) : match[1]
    const role = ROLE_WORDS.find(([re]) => re.test(match[2]))
    const klass = state.rateBook.laborClasses.find((row) => role?.[2].test(row.name))
    addField('add-employee', 0.9, { name: titleCase(spoken), role: role?.[1] ?? 'Laborer', laborClassId: klass?.id ?? state.rateBook.laborClasses[0]?.id ?? '', lang: spanish ? 'es' : 'en' })
  }
  const create = '(?:create|start|open|new|crea|abre|nuevo)\\s+(?:an?\\s+|un\\s+|una\\s+)?(?:new\\s+|nuevo\\s+)?'
  const newJob = text.match(new RegExp(`\\b${create}(?:job|project|proyecto|trabajo|obra)\\s+(?:called\\s+|named\\s+|llamado\\s+)?([^,.]+?)(?:\\s+(?:for|owner|para)\\s+([^,.]+))?(?=,|\\.|$)([^.]*)`))
  if (newJob) {
    onboarding = true
    const value = newJob[3].match(new RegExp(`(?:contract|contrato|value|valor)\\s*(?:is|of|de|por)?\\s*\\$?${N}`))
    addField('create-job', value ? 0.9 : 0.78, { name: titleCase(newJob[1]), owner: titleCase(newJob[2] ?? ''), contractValue: value ? Number(value[1]) : 0 })
  }
  const newTask = text.match(new RegExp(`\\b${create}(?:task|tarea)\\s+(?:to\\s+|called\\s+|para\\s+)?([^,.]+?)(?=\\s+(?:for|with|con|para)\\s+(?:the\\s+|la\\s+)?|,|\\.|$)([^.]*)`))
  if (newTask) {
    onboarding = true
    const rest = newTask[2]
    const wanted = state.crews.find((row) => fold(`${row.name} ${row.nameEs} ${row.code}`).split(/\s+/).some((word) => word.length > 3 && word !== 'crew' && rest.includes(word)))
    const hours = rest.match(new RegExp(`${N}\\s*${HOURS}`))
    addField('create-task', 0.86, {
      title: titleCase(newTask[1]),
      crewId: wanted?.id ?? crew?.id ?? state.crews[0]?.id ?? '',
      date: TOMORROW.test(rest) ? addWorkdays(today, 1) : today,
      hours: hours ? Number(hours[1]) : 4,
      jobId: input.jobId,
    })
  }

  // ---- Field report -----------------------------------------------------
  if (!onboarding) {
    // Hours and absences
    const absent = new Set<string>()
    const individual = new Set<string>()
    for (const person of people) {
      const tail = after(person, people, 80)
      if (/\b(sick|no[- ]?show|didn'?t show|called (?:in|out)|enferm[oa]|no vino|falto)\b/.test(tail)) {
        absent.add(person.id)
        addField('absence', 0.94, { employeeId: person.id, reason: /sick|enferm/.test(tail) ? 'Sick' : 'No show', date: today })
        continue
      }
      const hours = tail.match(new RegExp(`${N}\\s*${HOURS}`))
      if (!hours || Number(hours[1]) > 24) continue
      const extra = tail.match(new RegExp(`${N}\\s*(?:${HOURS}\\s*)?(?:of\\s+|de\\s+)?(?:overtime|ot\\b|tiempo extra|extra)`))
      const total = Number(hours[1])
      const ot = extra && Number(extra[1]) <= total ? Number(extra[1]) : Math.max(0, total - 10)
      const unit = units.find((row) => row.start >= person.end && row.start < person.end + 80)
      individual.add(person.id)
      addField('hours', 0.92, { employeeId: person.id, hours: total, ot, equipmentId: unit?.id ?? '', taskId: task?.id ?? '', date: today })
    }
    const worked = /\b(worked|put in|ran|trabaj(?:o|amos|aron)|hicimos|echamos)\b/.test(text)
    const crewHours =
      text.match(new RegExp(`(?:crew|everybody|everyone|cuadrilla|todos|we)\\b[^.]{0,40}?${N}\\s*${HOURS}`)) ?? text.match(new RegExp(`${N}\\s*${HOURS}[^.]{0,30}(?:crew|everybody|cuadrilla|todos)`))
    if (worked && crewHours && Number(crewHours[1]) <= 24) {
      const crewId = task?.crewId ?? crew?.id ?? ''
      const members = crewMembers(state, state.crews.find((row) => row.id === crewId)).filter((row) => !absent.has(row.id) && !individual.has(row.id))
      if (members.length) {
        const hours = Number(crewHours[1])
        addField('hours', 0.9, { crewId, people: members.map((row) => row.id).join(','), hours, ot: Math.max(0, hours - 10), equipmentId: '', taskId: task?.id ?? '', date: today })
      }
    }

    // Schedule
    const cause = /caliche|hard ?pan|rock|roca/.test(text)
      ? 'Caliche slower than booked'
      : /unmarked|duct|utility|gas line|linea|no marcad/.test(text)
        ? 'Unmarked utility conflict'
        : /rain|lluvia|mud|lodo|wind|viento/.test(text)
          ? 'Weather'
          : /waiting|esperando|never showed|no lleg/.test(text)
            ? 'Waiting on material or trade'
            : 'Reported from the field'
    const booked = text.match(new RegExp(`(?:booked|scheduled|planned|programad[ao]s?)\\s+(?:for\\s+)?${N}\\s*${HOURS}`))
    const need = text.match(new RegExp(`(?:take|need|closer to|looking at|more like|va a tomar|tomar)[^.\\d]{0,24}${N}`))
    const behind = text.match(new RegExp(`(?:delay(?:ed)?|behind|late|slip(?:ped)?|retras\\w*|atras\\w*|demor\\w*)[^.\\d]{0,30}${N}\\s*${HOURS}`)) ?? text.match(new RegExp(`${N}\\s*${HOURS}\\s*(?:behind|late|de retraso|tarde)`))
    const down = text.match(new RegExp(`(?:sat|stood|standing by|down|shut down|idle|parad\\w*)[^.\\d]{0,24}${N}\\s*${HOURS}`))
    const delay = booked && need && Number(need[1]) > Number(booked[1]) ? Number(need[1]) - Number(booked[1]) : behind ? Number(behind[1]) : down ? Number(down[1]) : 0
    const hold = /\b(hold|push|move|reschedul\w*|posponer|mover)\b/.test(text) && TOMORROW.test(text)
    const pour = hold && /\bpour|colado/.test(text) ? near.find((row) => row.weather === 'concrete') : undefined
    const target = pour ?? task
    if (hold && target) {
      const at = hourOf(text)
      addField('task-update', at?.stated ? 0.9 : 0.8, { taskId: target.id, status: 'ready', delayHrs: target.delayHrs, date: addWorkdays(today, 1), startHour: at?.hour ?? target.startHour, reason: cause })
    } else if (task && delay > 0 && delay <= 80) {
      addField('task-update', booked && need ? 0.88 : 0.84, { taskId: task.id, status: 'delayed', delayHrs: delay, reason: cause })
    } else if (task && /\b(finished|done with|wrapped up|completed|terminamos|acabamos)\b/.test(text)) {
      addField('task-update', 0.86, { taskId: task.id, status: 'done', delayHrs: task.delayHrs, reason: '' })
    } else if (task && /\b(started|got going|empezamos|arrancamos)\b/.test(text)) {
      addField('task-update', 0.84, { taskId: task.id, status: 'in-progress', delayHrs: task.delayHrs, reason: '' })
    }

    // Equipment
    for (const unit of units) {
      const tail = after(unit, units, 70)
      const lead = slice(Math.max(0, unit.start - 36), unit.start)
      const broken = tail.match(/\b(broke down|broke|won'?t start|leaking|hydraulic leak|overheat\w*|is down|went down|tagged out|blew a|se descompuso|descompuest[ao]|no arranca|tira aceite|fallando)\b/)
      if (broken) addField('equipment-status', 0.88, { equipmentId: unit.id, status: 'Down', issue: titleCase(broken[1]) })
      else if (task && /\b(swap|switch|send|bring|get us|move us|manda|cambia\w*|trae\w*)\b[^.]*$/.test(lead) && !task.equipmentIds.includes(unit.id)) {
        addField('equipment-assign', 0.86, { equipmentId: unit.id, taskId: task.id, replaceId: task.equipmentIds[0] ?? '' })
      }
    }

    // Quantities put in the ground
    const sticks = text.match(new RegExp(`(?:laid|set|put in|installed|pusimos|instalamos|metimos)[^.\\d]{0,20}${N}\\s*(?:sticks?|joints?|palos|tramos)`))
    const footage = text.match(new RegExp(`(?:laid|dug|opened|made|got|installed|put in|poured|abrimos|excavamos|pusimos|avanzamos|instalamos)[^.\\d]{0,28}${N}\\s*(?:feet|foot|ft|lf|pies)(?:\\s+(?:of|de)\\s+(?:la\\s+)?([a-z]+))?`))
    const size = text.match(new RegExp(`${N}[- ]?(?:inch|in\\b|pulgadas?)`))
    if (sticks || footage) {
      const material = /pipe|tuberia|tubo|palos|stick/.test(text) && sticks ? 'Pipe' : /trench|zanja/.test(text) ? 'Trench' : footage?.[2] ? titleCase(footage[2]) : 'Installed'
      const values: FieldValues = { taskId: task?.id ?? '', material, qty: sticks ? Number(sticks[1]) * STICK_FT : Number(footage![1]), unit: 'LF' }
      if (sticks) values.sticks = Number(sticks[1])
      if (size && sticks) values.sizeIn = Number(size[1])
      addField('material-installed', 0.84, values)
    }

    // Shortages and orders
    const ITEMS = '(couplings?|coples?|fittings?|valves?|valvulas?|gaskets?|empaques?|bags?|sacos?|sticks?|palos?|forms?|yards?|yardas?|tons?|toneladas?|loads?|viajes?)'
    const asking = /\b(?:need|short|missing|out of|order|get me|bring|faltan?|necesit\w+|ocupamos|pedir)\b/.test(text)
    for (const match of text.matchAll(new RegExp(`(?:${asking ? '\\b(?:and|y|plus)\\b|' : ''}need|short|missing|out of|order|get me|bring|faltan?|necesit\\w+|ocupamos|pedir)[^.\\d]{0,26}?${N}\\s*(?:more\\s+|mas\\s+)?${ITEMS}(?:\\s+mas)?(?:\\s+(?:of|de)\\s+(?:the\\s+|la\\s+)?([a-z]+))?`, 'g'))) {
      const item = match[2]
      const bulk = /yard|ton|load|viaje/.test(item)
      const named = match[3] ?? ''
      const stuff = /grava|gravel/.test(named || (bulk ? text : '')) ? 'Bedding gravel' : /concret|slurry/.test(named) ? titleCase(named) : named ? titleCase(named) : bulk ? 'Bedding gravel' : /coupl|cople/.test(item) ? 'Pipe couplings' : titleCase(item)
      const clause = text.slice(match.index).split(/\./)[0]
      const at = hourOf(clause)
      addField('material-need', 0.88, {
        item: stuff,
        qty: Number(match[1]),
        unit: /yard/.test(item) ? 'CY' : /ton/.test(item) ? 'TON' : /load|viaje/.test(item) ? 'LOADS' : 'EA',
        needBy: TOMORROW.test(clause) || TOMORROW.test(text) ? addWorkdays(today, 1) : today,
        needHour: at?.hour ?? 7,
        taskId: task?.id ?? '',
      })
    }

    // Weather readings
    const wind = text.match(new RegExp(`(?:wind|viento)[^.\\d]{0,24}${N}`))
    const humidity = text.match(new RegExp(`(?:humidity|humedad)[^.\\d]{0,24}${N}`))
    const rain = /\b(raining|rained|rain is|lloviendo|llovio|lightning)\b/.test(text)
    if (wind || humidity || rain) {
      const parts = [wind ? `Wind ${wind[1]} mph` : '', humidity ? `RH ${humidity[1]}%` : '', rain ? 'Rain on site' : ''].filter(Boolean)
      const values: FieldValues = { cause: 'Weather', note: parts.join(', '), taskId: target?.id ?? '' }
      if (wind) values.windMph = Number(wind[1])
      if (humidity) values.rhPct = Number(humidity[1])
      addField('delay', 0.88, values)
    }

    // Extra work the owner has not agreed to pay for
    const extraWork = /change order|extra work|unmarked|not on the (?:plans|drawings|blue stake|marks)|verbal\w*|told us to|said they'?d pay|differing|orden de cambio|trabajo extra|no (?:estaba )?marcad/.test(text)
    if (extraWork) {
      const guys = text.match(new RegExp(`${N}\\s*(?:guys|men|hands|people|muchachos|trabajadores|hombres)`))
      const count = guys ? Number(guys[1]) : crewMembers(state, crew).length || 4
      const hours = down ? Number(down[1]) : delay || 2
      const members = crewMembers(state, crew)
      const avg = members.length ? members.reduce((sum, row) => sum + loadedRate(state, row), 0) / members.length : 45
      const unit = state.equipment.find((row) => row.id === units[0]?.id)
      const yards = text.match(new RegExp(`${N}\\s*(?:yards?|yardas?)\\s*(?:of|de)\\s*(slurry|concrete|concreto|gravel|grava)`))
      const unitCost = yards ? (/gravel|grava/.test(yards[2]) ? 32 : /slurry/.test(yards[2]) ? 118 : 168) : 0
      const amount = (count * avg * hours + (unit ? equipmentHourlyRate(unit) * hours : 0) + (yards ? Number(yards[1]) * unitCost : 0)) * 1.15
      addField('change-order', /change order|said they'?d pay|orden de cambio/.test(text) ? 0.91 : 0.8, {
        title: /unmarked|duct|utility|no marcad/.test(text) ? 'Unmarked utility: standby and re-route' : cause === 'Caliche slower than booked' ? 'Differing site condition: caliche' : 'Extra work directed in the field',
        people: count,
        hours,
        equipmentId: unit?.id ?? '',
        yards: yards ? Number(yards[1]) : 0,
        amount: Math.round(amount / 10) * 10,
        directedBy: /inspector/.test(text) ? 'Inspector (verbal)' : /verbal|told us/.test(text) ? 'Owner rep (verbal)' : 'Not stated',
      })
    }

    // Safety
    const strike = /\bhit (?:an?|the)\b[^.]{0,24}(?:line|duct|gas|utility|main|conduit|cable)|pegamos (?:a |con )?[^.]{0,20}(?:linea|tubo)/.test(text)
    const hurt = /\b(got hurt|injured|cut his|broke his|fell off|se lastimo|se corto|se cayo)\b/.test(text)
    if (strike || hurt || /\b(near miss|close call|casi)\b/.test(text)) {
      addField('safety', 0.9, { kind: hurt && !/nobody|no one|nadie/.test(text) ? 'Incident' : 'Near Miss', topic: strike ? 'Utility strike' : hurt ? 'Injury reported by voice' : 'Close call', severity: strike || hurt ? 'High' : 'Medium' })
    }
  }

  // ---- Flags ------------------------------------------------------------
  for (const row of SOUND_ALIKES) {
    if (!row.near.test(folded)) continue
    for (const match of folded.matchAll(row.heard)) {
      addFlag({ kind: 'homophone', heard: raw.slice(match.index, match.index + match[0].length), start: match.index, end: match.index + match[0].length, suggestion: row.meant, reason: row.reason, confidence: row.confirm ? 0.62 : 0.88, confirm: false, options: [], links: [] })
    }
  }

  const unitAfter = (end: number) => folded.slice(end, end + 28).match(/^[\s-]*(?:more |mas |of |de |like )*(hours?|hrs?|horas?|feet|foot|ft|lf|pies|inch(?:es)?|pulgadas?|yards?|yardas?|tons?|toneladas?|percent|loads?|guys|psi|pie\b|buckets|palos|sticks?)/)?.[1] ?? ''
  const linksFor = (value: number, used: Set<string>) =>
    fields.flatMap((field) =>
      Object.entries(field.values)
        .filter(([key, held]) => held === value && !['startHour', 'delayHrs', 'needHour'].includes(key) && !used.has(`${field.id}.${key}`))
        .map(([key]) => ({ fieldId: field.id, key })),
    )
  const used = new Set<string>()
  for (const span of findNumbers(raw)) {
    const unit = unitAfter(span.end)
    const inches = /inch|pulgada/.test(unit)
    const other = inches && span.value >= 60 ? span.value / 10 : soundsLike(span.value, spanish)
    if (other == null || !unit) {
      // Onboarding numbers often have no unit after them but still drive money.
      if (!onboarding || other == null) continue
    }
    const links = linksFor(span.value, used)
    for (const link of links) used.add(`${link.fieldId}.${link.key}`)
    if (onboarding && links.length === 0) continue
    const odd = (/hour|hora|hrs/.test(unit) && span.value > 16 && !onboarding) || (inches && span.value >= 60)
    const options: FlagOption[] = [span.value, other].map((value) => ({ label: `${value}${unit ? ` ${unit}` : ''}`, value }))
    addFlag({
      kind: 'number',
      heard: raw.slice(span.start, span.end),
      start: span.start,
      end: span.end,
      suggestion: String(odd ? other : span.value),
      reason: odd ? `${span.value} ${unit} is unusual here. ${other} sounds the same over noise` : `${span.value} and ${other} sound alike over engine noise`,
      confidence: odd ? 0.35 : 0.64,
      confirm: links.length > 0,
      options: odd ? [...options].reverse() : options,
      links,
    })
  }

  for (const field of fields) {
    if (field.kind !== 'material-need') continue
    const unit = String(field.values.unit)
    if (unit !== 'CY' && unit !== 'TON') continue
    const word = unit === 'CY' ? /\b(?:yards?|yardas?)\b/ : /\b(?:tons?|toneladas?)\b/
    const at = folded.match(word)
    if (at?.index == null) continue
    const gravel = /gravel/i.test(String(field.values.item))
    if ((gravel && unit === 'CY') || (/concrete|slurry/i.test(String(field.values.item)) && unit === 'TON')) {
      addFlag({
        kind: 'unit',
        heard: raw.slice(at.index, at.index + at[0].length),
        start: at.index,
        end: at.index + at[0].length,
        suggestion: unit === 'CY' ? 'tons' : 'yards',
        reason: gravel ? 'The quarry sells bedding by the ton. 1 CY weighs about 1.4 tons' : 'Concrete is ordered by the yard',
        confidence: 0.55,
        confirm: true,
        options: [
          { label: unit === 'CY' ? 'Yards' : 'Tons', value: unit },
          { label: unit === 'CY' ? 'Tons' : 'Yards', value: unit === 'CY' ? 'TON' : 'CY' },
        ],
        links: [{ fieldId: field.id, key: 'unit' }],
      })
    }
  }

  for (const match of folded.matchAll(/(?:before|by|at|till|antes de las?|a las?)\s+((?:\d{1,2})|one|two|three|four|five|six|seven|eight|nine|ten|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)\b(?!\s*(?:a\.?m|p\.?m|oh|hundred|thousand|mil|hour|hora|feet|foot|inch|yard|ton|percent|\w+ (?:an|la) h))/g)) {
    const field = fields.find((row) => row.kind === 'material-need' && row.values.needHour)
    if (!field) continue
    const hour = findNumbers(match[1])[0]?.value ?? 0
    if (hour < 1 || hour > 12) continue
    const start = match.index + match[0].length - match[1].length
    addFlag({
      kind: 'meridiem',
      heard: raw.slice(start, start + match[1].length),
      start,
      end: start + match[1].length,
      suggestion: `${hour} AM`,
      reason: 'No AM or PM was said. A wrong guess parks a delivery for half a day',
      confidence: 0.7,
      confirm: true,
      options: [
        { label: `${hour} AM`, value: hour % 12 },
        { label: `${hour} PM`, value: (hour % 12) + 12 },
      ],
      links: fields.filter((row) => row.kind === 'material-need' && row.values.needHour === field.values.needHour).map((row) => ({ fieldId: row.id, key: 'needHour' })),
    })
    break
  }

  const nameFlag = (match: Match, kind: 'name' | 'equipment', key: string) => {
    const links = fields.flatMap((field) => (field.values[key] === match.id ? [{ fieldId: field.id, key }] : []))
    if (match.confidence >= CONFIRM_BELOW) return
    addFlag({
      kind,
      heard: match.heard,
      start: match.start,
      end: match.end,
      suggestion: match.label,
      reason: kind === 'name' ? `Closest name on the crew list (${Math.round(match.confidence * 100)}% match)` : match.others.length ? 'More than one unit fits what was said' : 'Matched by model or type, not unit number',
      confidence: match.confidence,
      confirm: links.length > 0,
      options: [{ label: match.label, value: match.id }, ...match.others.map((row) => ({ label: row.label, value: row.id }))],
      links,
    })
  }
  for (const person of people) if (!onboarding) nameFlag(person, 'name', 'employeeId')
  for (const unit of units) if (!onboarding) nameFlag(unit, 'equipment', 'equipmentId')

  if (!taskSure && task && !onboarding) {
    const links = fields.flatMap((field) => (field.values.taskId === task.id && field.kind === 'task-update' ? [{ fieldId: field.id, key: 'taskId' }] : []))
    if (links.length) {
      const options = [task, ...ranked.map((row) => row.task).filter((row) => row.id !== task.id)].slice(0, 4)
      addFlag({ kind: 'task', heard: '', start: 0, end: 0, suggestion: task.title, reason: 'The task was not named clearly', confidence: 0.6, confirm: true, options: options.map((row) => ({ label: row.title, value: row.id })), links })
    }
  }

  if (lang === 'mixed') {
    for (const term of GLOSSARY) {
      for (const match of folded.matchAll(term.es)) {
        addFlag({ kind: 'glossary', heard: raw.slice(match.index, match.index + match[0].length), start: match.index, end: match.index + match[0].length, suggestion: term.en, reason: `${term.term} = ${term.en}`, confidence: 0.95, confirm: false, options: [], links: [] })
      }
    }
  }

  // Always offer the diary entry, so nothing said on site gets lost.
  let corrected = raw
  for (const row of SOUND_ALIKES) {
    if (row.near.test(folded)) corrected = corrected.replace(new RegExp(row.heard.source, 'gi'), row.meant)
  }
  if (!onboarding && raw.trim()) addField('diary', 0.97, { note: corrected.trim(), author: author?.name ?? '' })

  return {
    detectedLang: lang,
    pairedEnglish: lang === 'en' ? corrected : gloss(corrected, 'en'),
    pairedSpanish: lang === 'es' ? corrected : gloss(corrected, 'es'),
    flags: flags.sort((a, b) => a.start - b.start),
    fields,
  }
}
