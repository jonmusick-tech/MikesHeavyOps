import type { FleetSnapshot, UnitTelemetry } from '../../services/adapters/types'
import type { AppState, Equipment } from '../../types'
import type { FleetInputs, HaulTicket } from '../../typesOps'
import { pmDue } from '../calc'

const WEEKS_PER_MONTH = 4.33
/** Idle hours still count toward services, so part of the operating rate is spent for nothing. */
const IDLE_WEAR_SHARE = 0.2

export interface UnitLeak {
  unit: UnitTelemetry
  utilization: number
  idlePct: number
  excessIdle: number
  fuelCost: number
  wearCost: number
  weekly: number
}

export interface FleetResult {
  rows: UnitLeak[]
  weekly: number
  monthly: number
  utilization: number
  idlePct: number
}

export function solveFleet(snapshot: FleetSnapshot, equipment: Equipment[], input: FleetInputs): FleetResult {
  const rows = snapshot.units.map((unit) => {
    const record = equipment.find((row) => row.id === unit.equipmentId)
    const allowed = (unit.engineHours * input.idleTargetPct) / 100
    const excessIdle = Math.max(0, unit.idleHours - allowed)
    const fuelCost = excessIdle * unit.idleGph * input.dieselPrice
    const wearCost = excessIdle * (record?.operatingRate ?? 0) * IDLE_WEAR_SHARE
    return {
      unit,
      utilization: unit.availableHours > 0 ? (unit.engineHours - unit.idleHours) / unit.availableHours : 0,
      idlePct: unit.engineHours > 0 ? unit.idleHours / unit.engineHours : 0,
      excessIdle,
      fuelCost,
      wearCost,
      weekly: fuelCost + wearCost,
    }
  })
  const weekly = rows.reduce((sum, row) => sum + row.weekly, 0)
  const engine = snapshot.units.reduce((sum, row) => sum + row.engineHours, 0)
  const idle = snapshot.units.reduce((sum, row) => sum + row.idleHours, 0)
  const available = snapshot.units.reduce((sum, row) => sum + row.availableHours, 0)
  return { rows: rows.sort((a, b) => b.weekly - a.weekly), weekly, monthly: weekly * WEEKS_PER_MONTH, utilization: available ? (engine - idle) / available : 0, idlePct: engine ? idle / engine : 0 }
}

export type LockState = 'clear' | 'watch' | 'locked'

export function lockState(unit: Equipment, workOrders: AppState['workOrders']): { state: LockState; reason: string } {
  const order = workOrders.find((row) => row.equipmentId === unit.id && row.status !== 'Closed')
  if (unit.status === 'Down') return { state: 'locked', reason: order ? `Tagged out: ${order.number} ${order.description}` : 'Tagged out' }
  const left = unit.lastPmHours + unit.pmInterval - unit.hourMeter
  if (pmDue(unit)) return { state: 'watch', reason: `Service overdue by ${Math.abs(left)} hrs` }
  if (left <= 40) return { state: 'watch', reason: `Service due in ${left} hrs` }
  return { state: 'clear', reason: `Next service in ${left} hrs` }
}

/** Dollars billed beyond what crossed the scale. Under 1% is normal moisture and scale variance. */
export function ticketGap(ticket: HaulTicket): { tons: number; loads: number; dollars: number; flagged: boolean } {
  const tons = Math.max(0, ticket.invoicedTons - ticket.scaleTons)
  const loads = ticket.invoicedLoads - ticket.scaleLoads
  const flagged = ticket.status !== 'matched' && (loads > 0 || tons > ticket.invoicedTons * 0.01)
  return { tons, loads, dollars: tons * ticket.unitPrice, flagged }
}
