import { createHash } from 'node:crypto'
import { z } from 'zod'
import { jobRollup } from '../shared/lib/calc'
import { bookingConflicts, clockLabel, projectBoard, type CascadeResult } from '../shared/lib/cascade'
import type { CapLevel } from '../shared/lib/economics'
import { hoursLeft, isOpen, repeatIssues, slaLabel } from '../shared/lib/flags'
import { money, shortDate, workdayToday, workdaysBetween } from '../shared/lib/format'
import { summarizeDays, type Forecast } from '../shared/lib/opt/weather'
import { buildRisks, burnAnomalies, type RiskItem } from '../shared/lib/risk'
import type { AppState } from '../shared/types'
import type { BriefingLine, HarnessConfig, SpendCaps } from '../shared/typesOps'
import { addWorkdays, inTimezone } from '../time'
import type { AiGateway, Caller } from './gateway'
import type { ProposalStore } from './ports'

export interface BriefingFacts {
  state: AppState
  forecast: Forecast | null
  /** Worker brief only. */
  crewId: string
  /** Worker brief only: the shift after this one. */
  nextShift: boolean
  spend: { today: number; month: number; caps: SpendCaps; level: CapLevel }
  accessChanges: { summary: string; actor: string }[]
}

interface Draft extends Omit<BriefingLine, 'section'> {}
type Drafts = Record<string, Draft[]>
const line = (tone: BriefingLine['tone'], text: string, textEs = text): Draft => ({ tone, text, textEs })
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`

const undecided = (state: AppState) =>
  state.voiceLog.map((row) => ({ row, open: row.distilledFields.filter((item) => !row.decisions.some((done) => done.fieldId === item.id)) })).filter(({ open }) => open.length)

function workerDrafts(facts: BriefingFacts, config: HarnessConfig, board: CascadeResult): Drafts {
  const { state } = facts
  const today = board.anchor
  const date = facts.nextShift ? addWorkdays(today, 1) : today
  const tasks = state.tasks.filter((row) => row.crewId === facts.crewId && row.date === date && row.status !== 'done').sort((a, b) => a.startHour - b.startHour)
  const units = state.equipment.filter((unit) => tasks.some((row) => row.equipmentIds.includes(unit.id)))
  const day = facts.forecast && summarizeDays(facts.forecast).find((row) => row.date === date)
  const moved = tasks.flatMap((task) => {
    const row = board.byTask.get(task.id)
    if (!row || row.slip < config.thresholds.minSlipHours || row.start <= row.plannedStart) return []
    const at = clockLabel(today, row.start)
    return [line('warn', `${task.title} now starts ${at}.`, `${task.titleEs} ahora empieza: ${at}.`)]
  })
  const weather: Draft[] = []
  if (day) {
    const [low, high, wind] = [day.low, day.high, day.wind].map(Math.round)
    weather.push(line('info', `${low} to ${high}°F, wind to ${wind} mph.`, `De ${low} a ${high}°F, viento hasta ${wind} mph.`))
    if (day.rain >= 0.1) weather.push(line('warn', 'Rain expected. Nobody enters a trench until it is checked again.', 'Se espera lluvia. Nadie entra a la zanja hasta que la revisen otra vez.'))
    else if (day.peakHeatIndex >= config.thresholds.heatIndexF) weather.push(line('warn', 'Hot day. Drink water every 20 minutes and rest in the shade.', 'Día caluroso. Toma agua cada 20 minutos y descansa en la sombra.'))
    else if (day.wind >= config.thresholds.windMph) weather.push(line('warn', 'Windy. Eye protection on, and stay clear of picks.', 'Mucho viento. Usa lentes y aléjate de las cargas.'))
  }
  const job = state.jobs.find((row) => row.id === tasks[0]?.jobId)
  return {
    changes: moved.length ? moved : [line('good', 'Nothing moved. Your plan is the same.', 'Nada cambió. Tu plan es el mismo.')],
    tasks: tasks.map((row) => line('info', `${row.title}. ${row.target}`, `${row.titleEs}. ${row.targetEs}`)),
    gear: units.map((unit) => (unit.status === 'Down' ? line('bad', `${unit.code} is tagged out. Do not start it.`, `${unit.code} está fuera de servicio. No la prendas.`) : line('info', `${unit.code}, ${unit.name}`))),
    weather,
    bigger: job ? [line('info', `This keeps ${job.name} moving for ${job.owner}.`, `Con esto, ${job.name} sigue adelante para ${job.owner}.`)] : [],
  }
}

function siteBossDrafts({ state }: BriefingFacts, config: HarnessConfig, board: CascadeResult): Drafts {
  const t = config.thresholds
  return {
    drift: board.hits.filter((row) => row.slip >= t.driftHours && row.plannedStart < 20).map((row) => {
      const task = state.tasks.find((item) => item.id === row.taskId)
      const cause = row.causes[0]?.text ?? 'Running long'
      return line(row.idleCost >= t.idleCostUsd ? 'bad' : 'warn', `${task?.title}: ${row.slip.toFixed(1)} hrs late. ${cause}.`, `${task?.titleEs}: ${row.slip.toFixed(1)} hrs tarde. ${cause}.`)
    }),
    conflicts: bookingConflicts(state, board.anchor, addWorkdays(board.anchor, 6)).map((row) => line('warn', `${shortDate(row.date)}: ${row.text}.`)),
    flags: state.flags.filter(isOpen).sort((a, b) => hoursLeft(a) - hoursLeft(b)).map((row) =>
      line(hoursLeft(row) < 0 || row.severity === 'stop-work' ? 'bad' : hoursLeft(row) < t.flagHoursLeft ? 'warn' : 'info', `${row.number} ${row.title}. ${slaLabel(row)}, ${row.ownerName}.`)),
    evidence: undecided(state).map(({ row, open }) => line('info', `${row.authorName}'s note has ${plural(open.length, 'item')} to approve.`)),
    people: state.rateBook.employees.filter((row) => row.active && ((row.weekHours ?? 0) > t.weekHours || (row.daysStraight ?? 0) >= t.daysStraight))
      .map((row) => line('warn', `${row.name}: ${row.weekHours ?? 0} hrs, ${row.daysStraight ?? 0} days straight. Rotate if you can.`)),
  }
}

function superDrafts({ state, forecast }: BriefingFacts, config: HarnessConfig, board: CascadeResult, risks: RiskItem[]): Drafts {
  const t = config.thresholds
  const today = board.anchor
  const end = addWorkdays(today, t.lookaheadDays)
  const booked = new Map<string, number>()
  for (const row of bookingConflicts(state, today, end)) booked.set(row.name, (booked.get(row.name) ?? 0) + 1)
  return {
    bottlenecks: risks.filter((row) => (row.category === 'schedule' || row.category === 'burn') && row.due <= end).map((row) => line('warn', `${row.title}. ${row.detail}`)),
    gates: state.gates.filter((row) => row.status === 'open' && row.needBy <= end)
      .map((row) => ({ row, slack: workdaysBetween(today, row.needBy) - row.leadDays }))
      .filter(({ slack }) => slack <= t.gateSlackDays)
      .sort((a, b) => a.slack - b.slack)
      .map(({ row, slack }) => line(slack < 0 ? 'bad' : 'warn', `${row.title}: needed ${shortDate(row.needBy)}, ${slack < 0 ? `${-slack} workdays short` : 'last chance to start'}.`)),
    weather: (forecast ? summarizeDays(forecast) : []).filter((row) => row.rain >= t.rainInches || row.level === 'stop').map((row) => {
      const worst = row.checks.find((item) => item.level === 'stop') ?? row.checks.find((item) => item.level === 'watch')
      return line(row.rain >= 0.5 ? 'bad' : 'warn', `${shortDate(row.date)}: ${worst ? `${worst.label}. ${worst.reason}` : `${row.rain.toFixed(2)} in. of rain`}.`)
    }),
    quality: repeatIssues(state.flags, t.repeatFlags).map((row) => line('warn', `${row.count} ${row.kind} flags on ${state.jobs.find((job) => job.id === row.jobId)?.number ?? 'one job'}. Look at the process, not the person.`)),
    resources: [...booked.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => line('warn', `${name} is double-booked on ${plural(count, 'day')}.`)),
  }
}

function pmDrafts({ state }: BriefingFacts, config: HarnessConfig, risks: RiskItem[]): Drafts {
  const t = config.thresholds
  return {
    margin: [
      ...state.jobs.map((job) => {
        const roll = jobRollup(job, state)
        const cpi = roll.actual > 0 ? roll.earned / roll.actual : 1
        const atRisk = risks.filter((row) => row.jobId === job.id).reduce((sum, row) => sum + row.expected, 0)
        return line(cpi < t.cpi ? 'bad' : 'good', `${job.number}: cost index ${cpi.toFixed(2)}, ${money(roll.actual)} spent for ${money(roll.earned)} earned, ${money(atRisk)} at risk.`)
      }),
      ...risks.filter((row) => row.expected >= t.riskUsd).map((row) => line('warn', `${money(row.expected)}: ${row.title}.`)),
    ],
    changes: [
      ...risks.filter((row) => row.id.startsWith('verbal-')).map((row) => line('bad', `${row.title}, about ${money(row.impact)}. ${row.detail}`)),
      ...state.changeOrders.filter((row) => row.status !== 'Approved').map((row) => line('warn', `${row.number} ${row.title}: ${money(row.amount)}, ${row.status.toLowerCase()}.`)),
    ],
    savings: state.savings.filter((row) => row.amount >= t.savingsUsd).sort((a, b) => b.amount - a.amount).map((row) => line('good', `${row.title}: ${money(row.amount)} booked.`)),
    burn: state.jobs.flatMap((job) => burnAnomalies(state, job)).map((row) =>
      line('warn', `${row.code} ${row.description} is costing ${money(row.latestUnitCost, 2)} per ${row.unit}, up ${Math.round((row.ratio - 1) * 100)}%.`)),
  }
}

function adminDrafts({ state, spend, accessChanges }: BriefingFacts, config: HarnessConfig): Drafts {
  const staleMs = config.thresholds.staleVoiceHours * 3_600_000
  const stale = undecided(state).filter(({ row }) => Date.now() - Date.parse(row.timestampIso) > staleMs)
  const pct = spend.caps.monthlyUsd > 0 ? (spend.month / spend.caps.monthlyUsd) * 100 : 100
  return {
    spend: [
      line(spend.level === 'ok' ? 'good' : spend.level === 'soft' ? 'warn' : 'bad', `Metered spend is ${money(spend.month, 2)} this month, ${pct.toFixed(0)}% of the ${money(spend.caps.monthlyUsd)} cap.`),
      line('info', `Today so far: ${money(spend.today, 2)} of ${money(spend.caps.dailyUsd)}.`),
    ],
    health: [
      ...(stale.length ? [line('warn', `${plural(stale.length, 'voice note')} waited more than ${config.thresholds.staleVoiceHours} hours for a decision.`)] : [line('good', 'No voice notes are stuck.')]),
      line('info', `${state.attachments.length} evidence files, ${state.flags.filter(isOpen).length} open flags.`),
    ],
    access: accessChanges.length ? accessChanges.map((row) => line('info', `${row.summary}, by ${row.actor}.`)) : [line('good', 'No permission changes logged.')],
  }
}

/** Every fact in a briefing comes from here. It needs no key and gives the same answer every time. */
export function buildLines(facts: BriefingFacts, config: HarnessConfig, timezone: string): BriefingLine[] {
  return inTimezone(timezone, () => {
    const { state } = facts
    const board = projectBoard(state)
    const risks = facts.forecast ? buildRisks(state, board, facts.forecast) : []
    const drafts =
      config.id === 'worker' ? workerDrafts(facts, config, board)
      : config.id === 'site-boss' ? siteBossDrafts(facts, config, board)
      : config.id === 'super' ? superDrafts(facts, config, board, risks)
      : config.id === 'pm' ? pmDrafts(facts, config, risks)
      : adminDrafts(facts, config)
    return config.sections.filter((row) => row.enabled).flatMap((row) => (drafts[row.id] ?? []).slice(0, row.limit).map((item) => ({ section: row.label, ...item })))
  })
}

export const rewriteSchema = z.strictObject({ lines: z.array(z.strictObject({ index: z.number().int().min(0).max(200), text: z.string().min(1).max(400), textEs: z.string().min(1).max(400) })).max(100) })

const numbersIn = (text: string) => (text.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((item) => item.replace(/,/g, ''))

/**
 * The model may reword a line and nothing else. Its wording is used only when every number in it is in the original line
 * and none is missing. Section, tone, order, and count always come from the deterministic builder.
 */
export function applyRewrite(lines: BriefingLine[], output: z.output<typeof rewriteSchema>): BriefingLine[] {
  return lines.map((row, index) => {
    const next = output.lines.find((item) => item.index === index)
    if (!next || /https?:|www\./i.test(next.text + next.textEs)) return row
    const facts = numbersIn(row.text).sort().join('|')
    const kept = (text: string) => numbersIn(text).sort().join('|') === facts
    return kept(next.text) && kept(next.textEs) ? { ...row, text: next.text, textEs: next.textEs } : row
  })
}

export async function makeBriefing(
  ports: { gateway: AiGateway; proposals: ProposalStore },
  input: { caller: Caller; userId: string; config: HarnessConfig; cadence: string; facts: BriefingFacts; periodKey: string | null },
) {
  const { caller, config, facts, cadence } = input
  const lines = buildLines(facts, config, caller.timezone)
  const want = config.routing[cadence] ?? config.routing.brief ?? 'rules'
  const { output, engine, degraded } = await ports.gateway.structured({
    caller, harnessId: config.id, want, schemaName: 'briefing_rewrite', schema: rewriteSchema,
    prompt: { system: config.prompt.system, task: `${config.prompt.task} Reword each line of the data in plain English and plain Spanish. Keep its index, its meaning, and every number exactly.` },
    data: { lines: lines.map((row, index) => ({ index, section: row.section, text: row.text, textEs: row.textEs })) },
    maxOutputTokens: config.maxOutputTokens,
  })
  const final = output ? applyRewrite(lines, output) : lines
  if (want !== 'rules') {
    await ports.proposals.saveProposal({
      kind: 'briefing', harnessId: config.id, harnessVersion: config.version, engine, degraded, requestedBy: input.userId, output: { lines: final },
      inputSha256: createHash('sha256').update(JSON.stringify(lines)).digest('hex'),
    })
  }
  const today = inTimezone(caller.timezone, () => workdayToday())
  const day = config.id === 'worker' && facts.nextShift ? addWorkdays(today, 1) : today
  const title = `${config.title}, ${shortDate(day)}`
  return ports.proposals.saveBriefing({
    harnessId: config.id, harnessVersion: config.version, cadence, audience: config.id === 'worker' ? facts.crewId : '',
    title, titleEs: config.id === 'worker' ? `Resumen del turno, ${shortDate(day, 'es-MX')}` : title, lines: final, engine, periodKey: input.periodKey,
  })
}
