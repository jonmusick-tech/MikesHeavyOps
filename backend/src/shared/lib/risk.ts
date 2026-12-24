// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState, Job, RouteId } from '../types'
import { lineEquipCost, lineLaborCost } from './calc'
import type { CascadeResult } from './cascade'
import { taskBurn } from './crew'
import { addDays, diffDays, money, shortDate, workdayToday, workdaysBetween } from './format'
import { pmDue } from './calc'
import type { Forecast } from './opt/weather'
import { summarizeDays } from './opt/weather'
import { decisionFor } from './voice/apply'

export type RiskCategory = 'utilities' | 'permits' | 'materials' | 'weather' | 'people' | 'changes' | 'burn' | 'schedule' | 'fleet'

export const RISK_CATEGORIES: { id: RiskCategory; label: string }[] = [
  { id: 'schedule', label: 'Schedule ripple' },
  { id: 'burn', label: 'Cost-code burn' },
  { id: 'changes', label: 'Unpaid changes' },
  { id: 'utilities', label: 'Utilities / 811' },
  { id: 'permits', label: 'Permits & inspections' },
  { id: 'materials', label: 'Materials & subs' },
  { id: 'weather', label: 'Weather' },
  { id: 'people', label: 'Certs & fatigue' },
  { id: 'fleet', label: 'Fleet' },
]

export type RiskFix =
  | { kind: 'confirm-gate'; gateId: string; label: string }
  | { kind: 'renew-gate'; gateId: string; label: string }
  | { kind: 'draft-co'; voiceId: string; fieldId: string; label: string }
  | { kind: 'route'; route: RouteId; label: string }

export interface RiskItem {
  id: string
  category: RiskCategory
  jobId: string
  title: string
  detail: string
  /** 0 to 1. */
  likelihood: number
  impact: number
  expected: number
  due: string
  fixes: RiskFix[]
}

export interface BurnAnomaly {
  jobId: string
  costCodeId: string
  code: string
  description: string
  unit: string
  latestDate: string
  latestUnitCost: number
  priorUnitCost: number
  budgetUnitCost: number
  ratio: number
  exposure: number
}

/** Compares the newest card's labor and equipment cost per unit with everything before it on the same code. */
export function burnAnomalies(state: Pick<AppState, 'timecards'>, job: Job): BurnAnomaly[] {
  const list: BurnAnomaly[] = []
  for (const code of job.costCodes) {
    const days = state.timecards
      .filter((card) => card.jobId === job.id)
      .map((card) => {
        const lines = card.lines.filter((line) => line.costCodeId === code.id)
        return {
          date: card.date,
          qty: lines.reduce((sum, line) => sum + line.qtyInstalled, 0),
          cost: lines.reduce((sum, line) => sum + lineLaborCost(line, card) + lineEquipCost(line, card), 0),
        }
      })
      .filter((row) => row.qty > 0 && row.cost > 0)
      .sort((a, b) => a.date.localeCompare(b.date))
    if (days.length < 2) continue
    const latest = days[days.length - 1]
    const prior = days.slice(0, -1)
    const priorQty = prior.reduce((sum, row) => sum + row.qty, 0)
    const priorUnitCost = prior.reduce((sum, row) => sum + row.cost, 0) / priorQty
    const latestUnitCost = latest.cost / latest.qty
    const ratio = latestUnitCost / priorUnitCost
    if (ratio < 1.25) continue
    const budgetUnitCost = code.budgetQty > 0 ? (code.laborBudget + code.burdenBudget + code.equipOwnBudget + code.equipOpBudget) / code.budgetQty : 0
    const remaining = Math.max(0, code.budgetQty - priorQty - latest.qty)
    // A bad day rarely lasts the whole job. Price it as if a quarter of the remaining work runs at that rate.
    const exposure = Math.min(Math.max(0, latestUnitCost - budgetUnitCost) * remaining * 0.25, code.budgetCost * 0.2)
    if (exposure > 0) list.push({ jobId: job.id, costCodeId: code.id, code: code.code, description: code.description, unit: code.unit, latestDate: latest.date, latestUnitCost, priorUnitCost, budgetUnitCost, ratio, exposure })
  }
  return list
}

const RAIN = 0.1

export function buildRisks(state: AppState, cascade: CascadeResult, forecast: Forecast): RiskItem[] {
  const today = workdayToday()
  const items: RiskItem[] = []
  const add = (row: Omit<RiskItem, 'expected'>) => items.push({ ...row, expected: row.likelihood * row.impact })

  // Tickets, permits, deliveries, inspections
  for (const gate of state.gates) {
    const category: RiskCategory = gate.kind === 'locate' ? 'utilities' : gate.kind === 'delivery' || gate.kind === 'subcontractor' ? 'materials' : 'permits'
    const linked = state.tasks.filter((task) => gate.taskIds.includes(task.id) && task.status !== 'done')
    if (gate.status === 'open') {
      const slack = workdaysBetween(today, gate.needBy) - gate.leadDays
      const days = workdaysBetween(today, gate.needBy)
      if (days > 12) continue
      add({
        id: `gate-${gate.id}`,
        category,
        jobId: gate.jobId,
        title: `${gate.title} is not confirmed`,
        detail: slack < 0 ? `Needed ${shortDate(gate.needBy)}, but it takes ${gate.leadDays} workdays. Already ${Math.abs(slack)} short.` : `Needed ${shortDate(gate.needBy)}. Start within ${slack} workday${slack === 1 ? '' : 's'}.`,
        likelihood: slack < 0 ? 0.7 : slack <= 1 ? 0.4 : 0.15,
        impact: gate.exposure,
        due: gate.needBy,
        fixes: [{ kind: 'confirm-gate', gateId: gate.id, label: 'Mark confirmed' }],
      })
    }
    if (gate.expires && linked.length) {
      const last = linked.map((task) => task.date).sort().pop() ?? today
      const left = diffDays(today, gate.expires)
      if (gate.expires <= last || left <= 3) {
        add({
          id: `expire-${gate.id}`,
          category,
          jobId: gate.jobId,
          title: left < 0 ? `${gate.ref} expired` : `${gate.ref} expires ${left === 0 ? 'today' : `in ${left} day${left === 1 ? '' : 's'}`}`,
          detail: `${gate.title}. Digging is planned through ${shortDate(last)}. A hit without a valid ticket puts the repair on you.`,
          likelihood: left <= 2 ? 0.55 : 0.3,
          impact: gate.exposure,
          due: gate.expires,
          fixes: [{ kind: 'renew-gate', gateId: gate.id, label: 'Log renewal (15 workdays)' }],
        })
      }
    }
  }

  // Weather against open trenches and gravel sitting in the rain
  const wet = summarizeDays(forecast).filter((day) => day.rain >= RAIN)
  for (const day of wet) {
    for (const task of state.tasks) {
      const spans = task.status !== 'done' && task.date <= day.date && workdaysBetween(task.date, day.date) * 10 < task.hours
      if (!spans || (task.weather !== 'trench' && task.weather !== 'concrete' && task.weather !== 'earthwork')) continue
      add({
        id: `rain-${task.id}-${day.date}`,
        category: 'weather',
        jobId: task.jobId,
        title: `Rain on "${task.title}"`,
        detail: `${day.rain.toFixed(2)} in. forecast ${shortDate(day.date)}. ${task.weather === 'trench' ? 'Open trench: pump, re-inspect, and re-classify soil.' : task.weather === 'concrete' ? 'Fresh concrete loses its finish.' : 'Wet subgrade stops compaction for a day or two.'}`,
        likelihood: Math.min(0.9, day.pop / 100 + 0.1),
        impact: taskBurn(state, task) * (day.rain >= 0.5 ? 10 : 5),
        due: day.date,
        fixes: [{ kind: 'route', route: 'weather', label: 'Find a better window' }],
      })
    }
    for (const gate of state.gates.filter((row) => row.rainSensitive && row.needBy >= addDays(day.date, -1) && row.needBy <= day.date)) {
      add({
        id: `wetload-${gate.id}`,
        category: 'materials',
        jobId: gate.jobId,
        title: `${gate.title} arrives into rain`,
        detail: `Delivered ${shortDate(gate.needBy)} with ${day.rain.toFixed(2)} in. forecast. Saturated bedding fails placement. Tarp it or move the slot.`,
        likelihood: Math.min(0.85, day.pop / 100),
        impact: gate.exposure,
        due: gate.needBy,
        fixes: [{ kind: 'route', route: 'my-month', label: 'Re-sequence' }],
      })
    }
  }

  // People
  for (const person of state.rateBook.employees.filter((row) => row.active)) {
    const crew = state.crews.find((row) => row.foremanId === person.id || row.memberIds.includes(person.id))
    const task = state.tasks.find((row) => row.crewId === crew?.id && row.status !== 'done')
    const jobId = task?.jobId ?? state.jobs[0]?.id ?? ''
    for (const item of person.certs ?? []) {
      const left = diffDays(today, item.expires)
      if (left > 14) continue
      add({
        id: `cert-${item.id}`,
        category: 'people',
        jobId,
        title: `${person.name}: ${item.name} ${left < 0 ? 'has expired' : `expires in ${left} days`}`,
        detail: `${left < 0 ? 'Cannot do that work until it is renewed' : `Good through ${shortDate(item.expires)}`}. ${crew?.name ?? 'The crew'} has no backup on record.`,
        likelihood: left < 0 ? 0.65 : left <= 5 ? 0.45 : 0.2,
        impact: /trench|crane/i.test(item.name) ? 9200 : 3800,
        due: item.expires,
        fixes: [{ kind: 'route', route: 'rate-book', label: 'Open crew list' }],
      })
    }
    const hours = person.weekHours ?? 0
    const streak = person.daysStraight ?? 0
    if (hours > 50 || streak >= 7) {
      add({
        id: `fatigue-${person.id}`,
        category: 'people',
        jobId,
        title: `${person.name}: ${hours} hrs this week, ${streak} days straight`,
        detail: 'Past 50 hours, output falls and mistakes climb. Rotate before adding overtime.',
        likelihood: hours > 55 || streak >= 10 ? 0.35 : 0.18,
        impact: 6400,
        due: today,
        fixes: [{ kind: 'route', route: 'crew-load', label: 'Compare recovery options' }],
      })
    }
  }

  // Work done on somebody's word
  for (const record of state.voiceLog) {
    for (const field of record.distilledFields.filter((row) => row.kind === 'change-order' && !decisionFor(record, row.id))) {
      add({
        id: `verbal-${record.id}`,
        category: 'changes',
        jobId: record.jobId,
        title: `Unbilled verbal change: ${field.values.title}`,
        detail: `${record.authorName} reported it ${shortDate(record.timestampIso.slice(0, 10))}, directed by ${String(field.values.directedBy).toLowerCase()}. No change order exists yet.`,
        likelihood: 0.6,
        impact: Number(field.values.amount),
        due: addDays(record.timestampIso.slice(0, 10), 5),
        fixes: [{ kind: 'draft-co', voiceId: record.id, fieldId: field.id, label: `Draft ${money(Number(field.values.amount))} change order` }],
      })
    }
  }
  for (const order of state.changeOrders.filter((row) => row.status !== 'Approved')) {
    add({
      id: `pco-${order.id}`,
      category: 'changes',
      jobId: order.jobId,
      title: `${order.number} is ${order.status === 'Draft' ? 'still a draft' : 'waiting on the owner'}`,
      detail: `${order.title}. Work is paid for out of your margin until it is approved.`,
      likelihood: order.status === 'Draft' ? 0.35 : 0.18,
      impact: order.amount,
      due: addDays(today, order.status === 'Draft' ? 3 : 14),
      fixes: [{ kind: 'route', route: 'changes', label: 'Open change orders' }],
    })
  }

  // Cost codes that turned
  for (const job of state.jobs) {
    for (const row of burnAnomalies(state, job)) {
      add({
        id: `burn-${row.costCodeId}`,
        category: 'burn',
        jobId: job.id,
        title: `${row.code} ${row.description}: cost per ${row.unit} up ${Math.round((row.ratio - 1) * 100)}%`,
        detail: `${money(row.latestUnitCost, 2)} on ${shortDate(row.latestDate)} against ${money(row.priorUnitCost, 2)} before. Budget is ${money(row.budgetUnitCost, 2)} for labor and equipment.`,
        likelihood: 0.5,
        impact: row.exposure,
        due: today,
        fixes: [{ kind: 'route', route: 'job-cost', label: 'Open job cost' }],
      })
    }
  }

  // What the board already says will slip
  for (const row of cascade.hits) {
    const root = row.causes.find((cause) => cause.kind === 'delay' || cause.kind === 'machine' || cause.kind === 'blocked')
    const task = state.tasks.find((item) => item.id === row.taskId)
    if (!root || !task) continue
    const downstream = cascade.hits.filter((item) => item.taskId !== row.taskId && item.causes.some((cause) => cause.sourceId === row.taskId))
    add({
      id: `slip-${row.taskId}`,
      category: 'schedule',
      jobId: task.jobId,
      title: `"${task.title}" finishes ${row.slip.toFixed(1)} hrs late`,
      detail: `${root.text}. ${downstream.length ? `Pushes ${downstream.length} task${downstream.length === 1 ? '' : 's'} behind it.` : 'Nothing behind it moves yet.'}`,
      likelihood: 0.85,
      impact: row.idleCost + row.overrunCost + downstream.reduce((sum, item) => sum + item.idleCost, 0),
      due: task.date,
      fixes: [{ kind: 'route', route: 'huddle', label: 'Fix it in the huddle' }],
    })
  }

  for (const unit of state.equipment.filter((row) => pmDue(row) && row.status !== 'Down')) {
    add({
      id: `pm-${unit.id}`,
      category: 'fleet',
      jobId: unit.assignedJobId ?? state.jobs[0]?.id ?? '',
      title: `${unit.code} is past its service interval`,
      detail: `${(unit.hourMeter - unit.lastPmHours).toLocaleString('en-US')} hrs since service on a ${unit.pmInterval}-hr interval.`,
      likelihood: 0.25,
      impact: Math.round(unit.hourlyRate * 40),
      due: today,
      fixes: [{ kind: 'route', route: 'fleet', label: 'Open a work order' }],
    })
  }

  return items.filter((row) => row.impact > 0).sort((a, b) => b.expected - a.expected)
}

export function riskLevel(item: RiskItem): 'bad' | 'warn' | 'good' {
  return item.expected >= 4000 ? 'bad' : item.expected >= 1200 ? 'warn' : 'good'
}

