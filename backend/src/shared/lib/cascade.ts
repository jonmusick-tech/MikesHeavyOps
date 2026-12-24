// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState, Equipment } from '../types'
import type { CrewTask } from '../typesOps'
import { crewMembers, taskBurn, taskIdleBurn } from './crew'
import { addWorkdays, clock, workdayToday, workdaysBetween } from './format'

/** Work clock: one 10-hour shift per workday starting at 6 AM. */
export const DAY_START = 6
export const SHIFT = 10

/** Repair time assumed when a down unit has no work order hours. */
const DEFAULT_REPAIR_HRS = 8

export type CauseKind = 'delay' | 'blocked' | 'machine' | 'dependency' | 'crew'

export interface Cause {
  kind: CauseKind
  /** Task or equipment id that pushed this one. */
  sourceId: string
  text: string
}

export interface Projection {
  taskId: string
  plannedStart: number
  plannedFinish: number
  start: number
  finish: number
  /** Hours the finish moved past plan. */
  slip: number
  idleHours: number
  idleCost: number
  overrunCost: number
  causes: Cause[]
}

export interface CascadeResult {
  anchor: string
  byTask: Map<string, Projection>
  hits: Projection[]
  idleHours: number
  idleCost: number
  overrunCost: number
  totalCost: number
  affectedCrewIds: string[]
  affectedJobIds: string[]
  affectedEmployeeIds: string[]
}

type Board = Pick<AppState, 'tasks' | 'equipment' | 'workOrders' | 'crews' | 'rateBook'>

export function toClock(anchor: string, date: string, hour: number): number {
  return workdaysBetween(anchor, date) * SHIFT + Math.min(Math.max(hour - DAY_START, 0), SHIFT)
}

export function fromClock(anchor: string, value: number, isFinish = false): { date: string; hour: number } {
  let day = Math.floor(value / SHIFT)
  let rest = value - day * SHIFT
  if (isFinish && rest < 1e-6) {
    day -= 1
    rest = SHIFT
  }
  return { date: addWorkdays(anchor, day), hour: DAY_START + rest }
}

export function clockLabel(anchor: string, value: number, isFinish = false): string {
  const { date, hour } = fromClock(anchor, value, isFinish)
  const day = workdaysBetween(anchor, date)
  const prefix = day === 0 ? 'today' : day === 1 ? 'tomorrow' : new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
  return `${prefix} ${clock(hour)}`
}

function repairHours(state: Board, unit: Equipment): number {
  const order = state.workOrders.find((row) => row.equipmentId === unit.id && row.status !== 'Closed')
  return order && order.hours > 0 ? order.hours : DEFAULT_REPAIR_HRS
}

export function projectBoard(state: Board, anchor = workdayToday()): CascadeResult {
  const byTask = new Map<string, Projection>()
  const tasks = new Map(state.tasks.map((task) => [task.id, task]))
  const planned = (task: CrewTask) => toClock(anchor, task.date, task.startHour)
  const crewPrev = new Map<string, string>()
  const lastOf = new Map<string, string>()
  for (const task of [...state.tasks].sort((a, b) => planned(a) - planned(b))) {
    const prev = lastOf.get(task.crewId)
    if (prev) crewPrev.set(task.id, prev)
    lastOf.set(task.crewId, task.id)
  }
  const visiting = new Set<string>()

  const project = (task: CrewTask): Projection => {
    const known = byTask.get(task.id)
    if (known) return known
    const plannedStart = planned(task)
    const plannedFinish = plannedStart + task.hours
    if (task.status === 'done' || visiting.has(task.id)) {
      const row: Projection = { taskId: task.id, plannedStart, plannedFinish, start: plannedStart, finish: plannedFinish, slip: 0, idleHours: 0, idleCost: 0, overrunCost: 0, causes: [] }
      if (task.status === 'done') byTask.set(task.id, row)
      return row
    }
    visiting.add(task.id)

    const causes: Cause[] = []
    let start = plannedStart
    let crewFree = plannedStart

    // Work already behind the crew: they cannot start this until they walk off the last one.
    const prevId = crewPrev.get(task.id)
    const prev = prevId ? tasks.get(prevId) : undefined
    if (prev) {
      const before = project(prev)
      // Overlapping plans are a booking conflict, not a delay, so only the slip carries forward.
      const free = Math.max(before.finish, plannedStart) - Math.max(0, before.plannedFinish - plannedStart)
      if (before.slip > 0 && free > start + 1e-6) {
        start = free
        crewFree = free
        causes.push({ kind: 'crew', sourceId: prev.id, text: `Crew tied up on "${prev.title}"` })
      }
    }

    for (const id of task.dependsOn) {
      const dep = tasks.get(id)
      if (!dep) continue
      const before = project(dep)
      const lag = Math.max(0, before.plannedFinish - plannedStart)
      const ready = before.finish - lag
      if (before.slip > 0 && ready > start + 1e-6) {
        start = ready
        causes.push({ kind: 'dependency', sourceId: dep.id, text: `Waiting on "${dep.title}"` })
      }
    }

    for (const unit of state.equipment) {
      if (!task.equipmentIds.includes(unit.id) || (unit.status !== 'Down' && unit.status !== 'Retired')) continue
      const ready = repairHours(state, unit)
      if (ready > start + 1e-6) {
        start = ready
        causes.push({ kind: 'machine', sourceId: unit.id, text: `${unit.code} is tagged out` })
      }
    }

    if (task.status === 'blocked') {
      start = Math.max(start, plannedStart + SHIFT)
      causes.push({ kind: 'blocked', sourceId: task.id, text: task.delayReason || 'Marked blocked' })
    }
    if (task.delayHrs > 0) {
      causes.push({ kind: 'delay', sourceId: task.id, text: task.delayReason || `Running ${task.delayHrs} hrs long` })
    }

    const finish = start + task.hours + task.delayHrs
    // Past one shift the crew gets sent to other work, so standby stops accruing.
    const idleHours = Math.min(SHIFT, Math.max(0, start - crewFree))
    const row: Projection = {
      taskId: task.id,
      plannedStart,
      plannedFinish,
      start,
      finish,
      slip: Math.max(0, finish - plannedFinish),
      idleHours,
      idleCost: idleHours * taskIdleBurn(state, task),
      overrunCost: task.delayHrs * taskBurn(state, task),
      causes,
    }
    visiting.delete(task.id)
    byTask.set(task.id, row)
    return row
  }

  for (const task of state.tasks) project(task)

  const hits = [...byTask.values()].filter((row) => row.slip > 0.01).sort((a, b) => a.start - b.start)
  const crews = new Set<string>()
  const jobs = new Set<string>()
  const people = new Set<string>()
  for (const row of hits) {
    const task = tasks.get(row.taskId)
    if (!task) continue
    crews.add(task.crewId)
    jobs.add(task.jobId)
    for (const member of crewMembers(state, state.crews.find((crew) => crew.id === task.crewId))) people.add(member.id)
  }
  const sum = (pick: (row: Projection) => number) => hits.reduce((total, row) => total + pick(row), 0)
  const idleCost = sum((row) => row.idleCost)
  const overrunCost = sum((row) => row.overrunCost)
  return {
    anchor,
    byTask,
    hits,
    idleHours: sum((row) => row.idleHours),
    idleCost,
    overrunCost,
    totalCost: idleCost + overrunCost,
    affectedCrewIds: [...crews],
    affectedJobIds: [...jobs],
    affectedEmployeeIds: [...people],
  }
}

/** Working units of the same class that are not already booked over this task's hours. */
export function swapCandidates(state: Pick<AppState, 'tasks' | 'equipment'>, task: CrewTask, downId: string): Equipment[] {
  const down = state.equipment.find((row) => row.id === downId)
  if (!down) return []
  const busy = new Set(
    state.tasks
      .filter((row) => row.id !== task.id && row.date === task.date && row.status !== 'done' && row.startHour < task.startHour + task.hours && task.startHour < row.startHour + row.hours)
      .flatMap((row) => row.equipmentIds),
  )
  return state.equipment.filter((row) => row.id !== downId && row.klass === down.klass && (row.status === 'Active' || row.status === 'PM Due') && !busy.has(row.id))
}

export interface BookingConflict {
  id: string
  kind: 'equipment' | 'crew'
  resourceId: string
  name: string
  date: string
  taskIds: string[]
  text: string
}

export function bookingConflicts(state: Pick<AppState, 'tasks' | 'equipment' | 'crews' | 'dispatch' | 'jobs'>, fromDate: string, toDate: string): BookingConflict[] {
  const list: BookingConflict[] = []
  const span = (task: CrewTask) => {
    const start = toClock(fromDate, task.date, task.startHour)
    return { start, end: start + task.hours }
  }
  const limit = toClock(fromDate, toDate, DAY_START + SHIFT)
  const open = state.tasks.filter((task) => task.status !== 'done' && span(task).end > 0 && span(task).start < limit)
  const seen = new Set<string>()
  const add = (kind: BookingConflict['kind'], resourceId: string, name: string, a: CrewTask, b: CrewTask) => {
    const date = [fromDate, a.date, b.date].sort().pop() ?? a.date
    const id = `${kind}-${resourceId}-${date}`
    if (seen.has(id)) return
    seen.add(id)
    list.push({ id, kind, resourceId, name, date, taskIds: [a.id, b.id], text: `${name} is booked on "${a.title}" and "${b.title}" at the same time` })
  }
  for (let i = 0; i < open.length; i += 1) {
    for (let j = i + 1; j < open.length; j += 1) {
      const a = open[i]
      const b = open[j]
      if (span(a).start >= span(b).end || span(b).start >= span(a).end) continue
      if (a.crewId === b.crewId) add('crew', a.crewId, state.crews.find((row) => row.id === a.crewId)?.name ?? 'Crew', a, b)
      for (const unitId of a.equipmentIds) {
        if (b.equipmentIds.includes(unitId)) add('equipment', unitId, state.equipment.find((row) => row.id === unitId)?.code ?? 'Unit', a, b)
      }
    }
  }
  const cards = new Map<string, typeof state.dispatch>()
  for (const row of state.dispatch) {
    if (row.date < fromDate || row.date > toDate) continue
    const key = `${row.date}|${row.shift}|${row.kind}|${row.resourceId}`
    cards.set(key, [...(cards.get(key) ?? []), row])
  }
  for (const rows of cards.values()) {
    const jobs = [...new Set(rows.map((row) => row.jobId))]
    const id = `equipment-${rows[0].resourceId}-${rows[0].date}`
    if (jobs.length < 2 || seen.has(id)) continue
    seen.add(id)
    const names = jobs.map((jobId) => state.jobs.find((job) => job.id === jobId)?.number ?? 'job').join(' and ')
    list.push({ id, kind: rows[0].kind === 'equipment' ? 'equipment' : 'crew', resourceId: rows[0].resourceId, name: rows[0].resourceName, date: rows[0].date, taskIds: [], text: `${rows[0].resourceName} is dispatched to ${names} on the same shift` })
  }
  return list.sort((a, b) => a.date.localeCompare(b.date))
}
