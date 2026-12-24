// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState, Employee, Equipment } from '../types'
import type { Crew, CrewTask } from '../typesOps'
import { equipmentHourlyRate } from './calc'

type Workspace = Pick<AppState, 'rateBook' | 'crews' | 'equipment'>

/** Assumed loaded wage when a person has no labor class yet. */
const FALLBACK_LOADED = 42

export function loadedRate(state: Pick<AppState, 'rateBook'>, employee: Employee | undefined): number {
  const klass = state.rateBook.laborClasses.find((row) => row.id === employee?.laborClassId)
  return klass ? klass.baseRate * (1 + klass.burdenPct / 100) : FALLBACK_LOADED
}

export function crewMembers(state: Pick<AppState, 'rateBook'>, crew: Crew | undefined): Employee[] {
  if (!crew) return []
  const ids = new Set([crew.foremanId, ...crew.memberIds])
  return state.rateBook.employees.filter((row) => ids.has(row.id) && row.active)
}

export function crewOf(state: Pick<AppState, 'crews'>, employeeId: string): Crew | undefined {
  return state.crews.find((crew) => crew.foremanId === employeeId || crew.memberIds.includes(employeeId))
}

/** Loaded labor $/hr for everybody on the crew. */
export function crewLaborBurn(state: Workspace, crewId: string): number {
  const crew = state.crews.find((row) => row.id === crewId)
  return crewMembers(state, crew).reduce((sum, row) => sum + loadedRate(state, row), 0)
}

export function taskUnits(state: Workspace, task: CrewTask): Equipment[] {
  return state.equipment.filter((row) => task.equipmentIds.includes(row.id))
}

/** Full working burn: crew labor plus owned and operating cost of the assigned iron. */
export function taskBurn(state: Workspace, task: CrewTask): number {
  return crewLaborBurn(state, task.crewId) + taskUnits(state, task).reduce((sum, unit) => sum + equipmentHourlyRate(unit), 0)
}

/** Standby burn: labor plus ownership only, because the engine is off. */
export function taskIdleBurn(state: Workspace, task: CrewTask): number {
  return crewLaborBurn(state, task.crewId) + taskUnits(state, task).reduce((sum, unit) => sum + unit.ownershipRate, 0)
}
