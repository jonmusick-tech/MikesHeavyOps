import { adapters } from '../services/adapters'
import type { AppState, Job } from '../types'
import type { SavingsModule } from '../typesOps'
import { estimateTotals, jobRollup } from './calc'
import { diffDays, todayIso } from './format'
import { solveCrewLoad } from './opt/crewload'
import { solveCuts } from './opt/cutstock'
import { solveFleet, ticketGap } from './opt/fleet'
import { ownedClasses, solveTakt } from './opt/takt'
import { solvePour, type Forecast } from './opt/weather'
import type { RiskItem } from './risk'

export const SAVINGS_LABEL: Record<SavingsModule, string> = {
  takt: 'Machine fit',
  cutstock: 'Cut stock',
  weather: 'Weather window',
  crewload: 'Crew load',
  fleet: 'Idle and fuel',
  risk: 'Haul tickets',
}

export interface SavingsLine {
  module: SavingsModule
  /** Found by the optimizer and not yet acted on. */
  identified: number
  booked: number
}

export const savingsKey = {
  takt: (state: AppState) => `takt:${state.optimizer.takt.taskId || 'scenario'}`,
  cutstock: (state: AppState) => `cutstock:${state.optimizer.cut.jobId}:${state.optimizer.cut.material}`,
  weather: (state: AppState) => `weather:${state.optimizer.pour.taskId || 'scenario'}`,
  crewload: (state: AppState) => `crewload:${state.optimizer.crewload.jobId}`,
  fleet: () => `fleet:${todayIso().slice(0, 7)}`,
  ticket: (id: string) => `risk:ticket:${id}`,
}

/** Every module's live number, recomputed from the same inputs its own screen uses. */
export function savingsRollup(state: AppState, forecast: Forecast): SavingsLine[] {
  const booked = new Set(state.savings.map((row) => row.key))
  const open = (key: string, amount: number) => (booked.has(key) ? 0 : amount)
  const snapshot = adapters.gps.latest(state.equipment, state.jobs, new Date())
  const hasTask = (id: string) => state.tasks.some((row) => row.id === id && row.status !== 'done')
  const live: Record<SavingsModule, number> = {
    takt: hasTask(state.optimizer.takt.taskId) ? open(savingsKey.takt(state), solveTakt(state.optimizer.takt, ownedClasses(state.equipment)).savings) : 0,
    cutstock: state.optimizer.cut.jobId ? open(savingsKey.cutstock(state), solveCuts(state.optimizer.cut).dollarsSaved) : 0,
    weather: hasTask(state.optimizer.pour.taskId) ? open(savingsKey.weather(state), solvePour(forecast, state.optimizer.pour).savings) : 0,
    crewload: state.optimizer.crewload.jobId ? open(savingsKey.crewload(state), solveCrewLoad(state.optimizer.crewload).savings) : 0,
    fleet: open(savingsKey.fleet(), solveFleet(snapshot, state.equipment, state.optimizer.fleet).monthly),
    risk: state.haulTickets.reduce((sum, row) => sum + (row.status === 'open' && ticketGap(row).flagged ? open(savingsKey.ticket(row.id), ticketGap(row).dollars) : 0), 0),
  }
  return (Object.keys(live) as SavingsModule[]).map((module) => ({
    module,
    identified: live[module],
    booked: state.savings.filter((row) => row.module === module).reduce((sum, row) => sum + row.amount, 0),
  }))
}

export interface JobForecast {
  job: Job
  contract: number
  approvedChanges: number
  pendingChanges: number
  budget: number
  actual: number
  earned: number
  planned: number
  eac: number
  pctComplete: number
  cpi: number
  spi: number
  /** Overhead, bond, and indirects carried in the bid. */
  fixed: number
  bidProfit: number
  forecastProfit: number
  atRisk: number
  bookedSavings: number
}

export function forecastJob(state: AppState, job: Job, risks: RiskItem[]): JobForecast {
  const roll = jobRollup(job, state)
  const estimate = state.estimates.find((row) => row.id === job.sourceEstimateId)
  const totals = estimate ? estimateTotals(estimate) : null
  const fixed = totals ? totals.indirects + totals.overhead + totals.bond + totals.tax : 0
  const changes = state.changeOrders.filter((row) => row.jobId === job.id)
  const approvedChanges = changes.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + row.amount, 0)
  const pendingChanges = changes.filter((row) => row.status !== 'Approved').reduce((sum, row) => sum + row.amount, 0)
  const end = job.site?.endDate
  const span = end ? diffDays(job.startDate, end) : 0
  const elapsed = span > 0 ? Math.min(1, Math.max(0, diffDays(job.startDate, todayIso()) / span)) : 0
  // Jobs ramp up and taper off, so planned value follows an S-curve instead of a straight line.
  const planned = roll.budget * elapsed * elapsed * (3 - 2 * elapsed)
  // Approved changes usually carry their own cost. Assume they were priced at the job's own bid margin.
  const changeCost = approvedChanges * (job.contractValue > 0 ? Math.min(1, roll.budget / job.contractValue) : 0.85)
  const bookedSavings = state.savings.filter((row) => row.jobId === job.id).reduce((sum, row) => sum + row.amount, 0)
  const eac = roll.projected + changeCost
  return {
    job,
    contract: job.contractValue,
    approvedChanges,
    pendingChanges,
    budget: roll.budget,
    actual: roll.actual,
    earned: roll.earned,
    planned,
    eac,
    pctComplete: roll.pctComplete,
    cpi: roll.actual > 0 ? roll.earned / roll.actual : 1,
    spi: planned > 0 ? roll.earned / planned : 1,
    fixed,
    bidProfit: job.contractValue - roll.budget - fixed,
    forecastProfit: job.contractValue + approvedChanges - eac - fixed,
    atRisk: risks.filter((row) => row.jobId === job.id).reduce((sum, row) => sum + row.expected, 0),
    bookedSavings,
  }
}
