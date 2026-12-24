import adminConfig from '../config/harness/admin.json'
import pmConfig from '../config/harness/pm.json'
import siteBossConfig from '../config/harness/site-boss.json'
import superConfig from '../config/harness/super.json'
import workerConfig from '../config/harness/worker.json'
import type { AppState, UserRole } from '../types'
import type { Briefing, BriefingLine, CrewTask, HarnessConfig, HarnessId, ModelTier } from '../typesOps'
import type { CascadeResult } from './cascade'
import { bookingConflicts, clockLabel, fromClock } from './cascade'
import { crewOf } from './crew'
import { spendStatus } from './economics'
import { hoursLeft, isOpen, repeatIssues, slaLabel } from './flags'
import { addWorkdays, clock, diffDays, money, shortDate, uid, workdayToday, workdaysBetween } from './format'
import { lockState } from './opt/fleet'
import { summarizeDays, type Forecast } from './opt/weather'
import { forecastJob, SAVINGS_LABEL, savingsRollup } from './portfolio'
import { burnAnomalies, type RiskItem } from './risk'
import { openFields } from './voice/apply'

export const HARNESS_IDS: HarnessId[] = ['worker', 'site-boss', 'super', 'pm', 'admin']

export const ROLE_HARNESS: Record<UserRole, HarnessId> = { 'Day Worker': 'worker', 'Site Boss': 'site-boss', Superintendent: 'super', 'Project Manager': 'pm', Admin: 'admin' }

export function defaultHarness(): Record<HarnessId, HarnessConfig> {
  return {
    worker: workerConfig as HarnessConfig,
    'site-boss': siteBossConfig as HarnessConfig,
    super: superConfig as HarnessConfig,
    pm: pmConfig as HarnessConfig,
    admin: adminConfig as HarnessConfig,
  }
}

export function bumpVersion(version: string): string {
  const [major = 1, minor = 0] = version.split('.').map(Number)
  return `${major}.${minor + 1}.0`
}

/** Problems that would make an edited harness unsafe or useless to run. */
export function checkHarness(config: HarnessConfig): string[] {
  const issues: string[] = []
  if (!/untrusted/i.test(config.prompt.system)) issues.push('The system prompt must keep the line that treats field data as untrusted.')
  if (!/person approves/i.test(config.prompt.system)) issues.push('The system prompt must keep the line that a person approves every change.')
  if (!config.sections.some((row) => row.enabled)) issues.push('Turn on at least one section.')
  if (config.maxOutputTokens < 100 || config.maxOutputTokens > 4000) issues.push('Output limit must be between 100 and 4,000 tokens.')
  for (const [key, value] of Object.entries(config.thresholds)) if (!Number.isFinite(value) || value < 0) issues.push(`${key} must be zero or more.`)
  return issues
}

export interface BriefingContext {
  cascade: CascadeResult
  forecast: Forecast
  risks: RiskItem[]
  /** Worker brief only: whose day, and which day. */
  employeeId?: string
  date?: string
}

type Draft = Omit<BriefingLine, 'section'>
const line = (tone: BriefingLine['tone'], text: string, textEs = text): Draft => ({ tone, text, textEs })

export function tasksOn(state: Pick<AppState, 'tasks'>, cascade: CascadeResult, crewId: string, date: string): CrewTask[] {
  const day = workdaysBetween(cascade.anchor, date) * 10
  return state.tasks
    .filter((task) => {
      if (task.crewId !== crewId) return false
      const row = cascade.byTask.get(task.id)
      if (!row) return false
      const planned = row.plannedStart < day + 10 && row.plannedFinish > day
      const projected = row.start < day + 10 && row.finish > day
      return planned || projected
    })
    .sort((a, b) => (cascade.byTask.get(a.id)?.start ?? 0) - (cascade.byTask.get(b.id)?.start ?? 0))
}

function workerLines(state: AppState, config: HarnessConfig, ctx: BriefingContext): Record<string, Draft[]> {
  const date = ctx.date ?? ctx.cascade.anchor
  const crew = crewOf(state, ctx.employeeId ?? state.actingEmployeeId)
  const tasks = crew ? tasksOn(state, ctx.cascade, crew.id, date) : []
  const day = summarizeDays(ctx.forecast).find((row) => row.date === date)
  const job = state.jobs.find((row) => row.id === tasks[0]?.jobId)
  const changes: Draft[] = []
  for (const task of tasks) {
    const row = ctx.cascade.byTask.get(task.id)
    if (row && row.slip >= config.thresholds.minSlipHours && row.start > row.plannedStart) {
      const at = fromClock(ctx.cascade.anchor, row.start)
      changes.push(line('warn', `${task.title} now starts ${clockLabel(ctx.cascade.anchor, row.start)}.`, `${task.titleEs} ahora empieza ${at.date === ctx.cascade.anchor ? 'hoy' : at.date === addWorkdays(ctx.cascade.anchor, 1) ? 'mañana' : shortDate(at.date, 'es-MX')} a las ${clock(at.hour)}.`))
    }
  }
  const units = state.equipment.filter((unit) => tasks.some((task) => task.equipmentIds.includes(unit.id)))
  const weather: Draft[] = []
  if (day) {
    weather.push(line('info', `${Math.round(day.low)} to ${Math.round(day.high)}°F, wind to ${Math.round(day.wind)} mph.`, `De ${Math.round(day.low)} a ${Math.round(day.high)}°F, viento hasta ${Math.round(day.wind)} mph.`))
    if (day.rain >= 0.1) weather.push(line('warn', 'Rain expected. Nobody enters a trench until it is checked again.', 'Se espera lluvia. Nadie entra a la zanja hasta que la revisen otra vez.'))
    else if (day.peakHeatIndex >= config.thresholds.heatIndexF) weather.push(line('warn', 'Hot day. Drink water every 20 minutes and rest in the shade.', 'Día caluroso. Toma agua cada 20 minutos y descansa en la sombra.'))
    else if (day.wind >= config.thresholds.windMph) weather.push(line('warn', 'Windy. Eye protection on, and stay clear of picks.', 'Mucho viento. Usa lentes y aléjate de las cargas.'))
    else if (day.low < 40) weather.push(line('info', 'Cold start. Watch for frost on steel and ramps.', 'Mañana fría. Cuidado con la escarcha en acero y rampas.'))
  }
  const progress = job ? ctx.cascade : null
  return {
    changes: changes.length ? changes : [line('good', 'Nothing moved. Your plan is the same.', 'Nada cambió. Tu plan es el mismo.')],
    tasks: tasks.map((task) => line('info', `${task.title}. ${task.target}`, `${task.titleEs}. ${task.targetEs}`)),
    gear: units.map((unit) => {
      const lock = lockState(unit, state.workOrders)
      return lock.state === 'locked' ? line('bad', `${unit.code} is tagged out. Do not start it.`, `${unit.code} está fuera de servicio. No la prendas.`) : line('info', `${unit.code}, ${unit.name}`, `${unit.code}, ${unit.name}`)
    }),
    weather,
    bigger: job && progress ? [line('info', `This keeps ${job.name.split('—')[0].trim()} on schedule for ${job.owner}.`, `Con esto, ${job.name.split('—')[0].trim()} sigue a tiempo para ${job.owner}.`)] : [],
  }
}

function siteBossLines(state: AppState, config: HarnessConfig, ctx: BriefingContext): Record<string, Draft[]> {
  const t = config.thresholds
  const today = ctx.cascade.anchor
  return {
    drift: ctx.cascade.hits
      .filter((row) => row.slip >= t.driftHours && row.plannedStart < 20)
      .map((row) => {
        const task = state.tasks.find((item) => item.id === row.taskId)
        const cause = row.causes[0]?.text ?? 'Running long'
        return line(row.idleCost >= t.idleCostUsd ? 'bad' : 'warn', `${task?.title}: ${row.slip.toFixed(1)} hrs late. ${cause}.`, `${task?.titleEs}: ${row.slip.toFixed(1)} hrs tarde. ${cause}.`)
      }),
    conflicts: bookingConflicts(state, today, addWorkdays(today, 6)).map((row) => line('warn', `${shortDate(row.date)}: ${row.text}.`)),
    flags: state.flags
      .filter(isOpen)
      .sort((a, b) => hoursLeft(a) - hoursLeft(b))
      .map((row) => line(hoursLeft(row) < 0 || row.severity === 'stop-work' ? 'bad' : hoursLeft(row) < t.flagHoursLeft ? 'warn' : 'info', `${row.number} ${row.title}. ${slaLabel(row)}, ${row.ownerName}.`)),
    evidence: state.voiceLog.filter((row) => openFields(row).length).map((row) => line('info', `${row.authorName}'s note has ${openFields(row).length} item${openFields(row).length === 1 ? '' : 's'} to approve.`)),
    people: state.rateBook.employees
      .filter((row) => row.active && ((row.weekHours ?? 0) > t.weekHours || (row.daysStraight ?? 0) >= t.daysStraight))
      .map((row) => line('warn', `${row.name}: ${row.weekHours} hrs, ${row.daysStraight} days straight. Rotate if you can.`)),
  }
}

function superLines(state: AppState, config: HarnessConfig, ctx: BriefingContext): Record<string, Draft[]> {
  const t = config.thresholds
  const today = ctx.cascade.anchor
  const end = addWorkdays(today, t.lookaheadDays)
  const conflicts = bookingConflicts(state, today, end)
  const heavy = new Map<string, number>()
  for (const row of conflicts) heavy.set(row.name, (heavy.get(row.name) ?? 0) + 1)
  return {
    bottlenecks: ctx.risks.filter((row) => (row.category === 'schedule' || row.category === 'burn') && row.due <= end).map((row) => line('warn', `${row.title}. ${row.detail}`)),
    gates: state.gates
      .filter((row) => row.status === 'open' && row.needBy <= end)
      .map((row) => ({ row, slack: workdaysBetween(today, row.needBy) - row.leadDays }))
      .filter(({ slack }) => slack <= t.gateSlackDays)
      .sort((a, b) => a.slack - b.slack)
      .map(({ row, slack }) => line(slack < 0 ? 'bad' : 'warn', `${row.title}: needed ${shortDate(row.needBy)}, ${slack < 0 ? `${-slack} workdays short` : 'last chance to start'}.`)),
    weather: summarizeDays(ctx.forecast)
      .filter((day) => day.rain >= t.rainInches || day.level === 'stop')
      .map((day) => {
        const worst = day.checks.find((row) => row.level === 'stop') ?? day.checks.find((row) => row.level === 'watch')
        return line(day.rain >= 0.5 ? 'bad' : 'warn', `${shortDate(day.date)}: ${worst ? `${worst.label}. ${worst.reason}` : `${day.rain.toFixed(2)} in. of rain`}.`)
      }),
    quality: repeatIssues(state.flags, t.repeatFlags).map((row) => line('warn', `${row.count} ${row.kind} flags on ${state.jobs.find((job) => job.id === row.jobId)?.number}. Look at the process, not the person.`)),
    resources: [...heavy.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => line('warn', `${name} is double-booked on ${count} day${count === 1 ? '' : 's'}.`)),
  }
}

function pmLines(state: AppState, config: HarnessConfig, ctx: BriefingContext): Record<string, Draft[]> {
  const t = config.thresholds
  const today = workdayToday()
  const jobs = state.jobs.map((job) => forecastJob(state, job, ctx.risks))
  return {
    margin: [
      ...jobs.map((row) => line(row.cpi < t.cpi ? 'bad' : row.forecastProfit < row.bidProfit ? 'warn' : 'good', `${row.job.number}: forecast profit ${money(row.forecastProfit)} against ${money(row.bidProfit)} bid, with ${money(row.atRisk)} at risk.`)),
      ...ctx.risks.filter((row) => row.expected >= t.riskUsd).map((row) => line('warn', `${money(row.expected)}: ${row.title}.`)),
    ],
    changes: [
      ...ctx.risks.filter((row) => row.id.startsWith('verbal-')).map((row) => line('bad', `${row.title}, about ${money(row.impact)}. ${row.detail}`)),
      ...state.changeOrders.filter((row) => row.status !== 'Approved').map((row) => line('warn', `${row.number} ${row.title}: ${money(row.amount)}, ${row.status.toLowerCase()}.`)),
    ],
    savings: savingsRollup(state, ctx.forecast)
      .filter((row) => row.identified >= t.savingsUsd)
      .sort((a, b) => b.identified - a.identified)
      .map((row) => line('good', `${SAVINGS_LABEL[row.module]}: ${money(row.identified)} waiting for a decision.`)),
    burn: state.jobs.flatMap((job) => burnAnomalies(state, job)).map((row) => line(diffDays(row.latestDate, today) < 30 ? 'warn' : 'info', `${row.code} ${row.description} is costing ${money(row.latestUnitCost, 2)} per ${row.unit}, up ${Math.round((row.ratio - 1) * 100)}%.`)),
  }
}

function adminLines(state: AppState, config: HarnessConfig): Record<string, Draft[]> {
  const spend = spendStatus(state.usage, { ...state.spendCaps, softAlertPct: config.thresholds.softAlertPct, hardAlertPct: config.thresholds.hardAlertPct })
  const stale = state.voiceLog.filter((row) => openFields(row).length && Date.now() - Date.parse(row.timestampIso) > config.thresholds.staleVoiceHours * 3_600_000)
  const waiting = Math.max(0, (state.audit[state.audit.length - 1]?.seq ?? 0) - state.syncedSeq)
  const access = state.audit.filter((row) => row.type === 'setRbac' || row.type === 'resetRbac' || row.type === 'saveUser').slice(-3).reverse()
  return {
    spend: [
      line(spend.level === 'ok' ? 'good' : spend.level === 'soft' ? 'warn' : 'bad', `Metered spend is ${money(spend.month, 2)} this month, ${spend.monthlyPct.toFixed(0)}% of the ${money(state.spendCaps.monthlyUsd)} cap.`),
      line('info', `${state.usage.filter((row) => row.model === 'rules').length} of ${state.usage.length} calls were answered by local rules at no cost.`),
    ],
    health: [
      line(waiting > 5 ? 'warn' : 'good', waiting === 0 ? 'Everything is synced.' : `${waiting} change${waiting === 1 ? ' is' : 's are'} waiting to sync.`),
      ...(stale.length ? [line('warn', `${stale.length} voice note${stale.length === 1 ? ' has' : 's have'} waited more than ${config.thresholds.staleVoiceHours} hours for a decision.`)] : []),
      line('info', `${state.attachments.length} evidence files, ${state.flags.filter(isOpen).length} open flags.`),
    ],
    access: access.length ? access.map((row) => line('info', `${row.summary}, by ${row.actor}.`)) : [line('good', 'No permission changes logged.')],
  }
}

/** Deterministic briefing. The hosted API can hand the same sections to a model for wording, never for facts. */
export function buildBriefing(state: AppState, id: HarnessId, ctx: BriefingContext, cadence: string): Briefing {
  const config = state.harness[id]
  const drafts =
    id === 'worker' ? workerLines(state, config, ctx) : id === 'site-boss' ? siteBossLines(state, config, ctx) : id === 'super' ? superLines(state, config, ctx) : id === 'pm' ? pmLines(state, config, ctx) : adminLines(state, config)
  const lines = config.sections.filter((row) => row.enabled).flatMap((row) => (drafts[row.id] ?? []).slice(0, row.limit).map((item) => ({ ...item, section: row.label })))
  const engine: ModelTier = 'rules'
  const day = ctx.date ?? ctx.cascade.anchor
  return {
    id: uid('bf'),
    harnessId: id,
    harnessVersion: config.version,
    cadence,
    at: new Date().toISOString(),
    title: `${config.title}, ${shortDate(day)}`,
    titleEs: id === 'worker' ? `Resumen del turno, ${shortDate(day, 'es-MX')}` : `${config.title}, ${shortDate(day)}`,
    lines,
    engine,
  }
}

