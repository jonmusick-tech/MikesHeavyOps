// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { CrewLoadInputs } from '../../typesOps'

export type RecoveryId = 'overtime' | 'second-crew' | 'weekend' | 'resequence' | 'accept'

export interface RecoveryScenario {
  id: RecoveryId
  label: string
  detail: string
  directCost: number
  delayDays: number
  delayCost: number
  total: number
  /** Profit gained against accepting the delay. */
  net: number
  daysToRecover: number
  productivity: number
}

export interface CrewLoadResult {
  scenarios: RecoveryScenario[]
  best: RecoveryScenario
  accept: RecoveryScenario
  savings: number
}

const SHIFT = 10
/** Share of a normal shift a brand-new crew produces while it learns the site. */
const NEW_CREW_FACTOR = 0.85

/**
 * Output per overtime hour. Every hour past 40 in the week costs about 1.25% of output,
 * and hours past 12 in one day lose another 5% each. Floors at 55%.
 */
export function overtimeProductivity(weeklyHours: number, dailyHours: number): number {
  const weekly = Math.max(0, weeklyHours - 40) * 0.0125
  const daily = Math.max(0, dailyHours - 12) * 0.05
  return Math.max(0.55, 1 - weekly - daily)
}

function delayCost(input: CrewLoadInputs, days: number): number {
  const late = Math.max(0, days - input.floatDays)
  return late * (input.ldPerDay + input.overheadPerDay)
}

export function solveCrewLoad(input: CrewLoadInputs): CrewLoadResult {
  const slip = Math.max(0, input.slipHours)
  const loaded = input.baseRate * (1 + input.burdenPct / 100)
  const straight = input.crewSize * loaded
  /** Premium pay carries burden too, so each multiplier applies to the loaded rate. */
  const crewHour = (multiplier: number) => straight * multiplier + input.equipBurn
  // The missing work has to be paid for once in every scenario, so only cost above straight time counts.
  const baseline = slip * crewHour(1)
  const slipDays = slip / SHIFT

  const build = (id: RecoveryId, label: string, detail: string, gross: number, daysToRecover: number, delayDays: number, productivity: number): RecoveryScenario => {
    const directCost = Math.max(0, gross - baseline)
    const late = delayCost(input, delayDays)
    return { id, label, detail, directCost, delayDays, delayCost: late, total: directCost + late, net: 0, daysToRecover, productivity }
  }

  const otDaily = Math.max(0.5, input.otHoursPerDay)
  const otDays = (rate: number) => slip / rate / otDaily
  const firstPass = overtimeProductivity(input.weeklyHours + otDaily, SHIFT + otDaily)
  const weeks = Math.max(1, otDays(firstPass) / 6)
  const otEff = overtimeProductivity(input.weeklyHours + otDaily * Math.min(6, Math.max(1, otDays(firstPass) / weeks)), SHIFT + otDaily)
  const otHours = slip / otEff
  // Hours past 12 in a day pay double time.
  const doubleShare = Math.max(0, SHIFT + otDaily - 12) / otDaily
  const otMultiplier = 1.5 * (1 - doubleShare) + 2 * doubleShare
  const days = otHours / otDaily

  const crewDays = slip / NEW_CREW_FACTOR / SHIFT
  const secondGross = (slip / NEW_CREW_FACTOR) * crewHour(1) + input.mobCost + crewDays * input.supervisionPerDay

  const weekendEff = overtimeProductivity(input.weeklyHours + SHIFT, SHIFT)
  const weekendHours = slip / weekendEff
  const weekendShifts = Math.ceil(weekendHours / SHIFT - 1e-9)
  let weekendGross = 0
  for (let n = 0, left = weekendHours; n < weekendShifts; n += 1, left -= SHIFT) {
    weekendGross += Math.min(SHIFT, left) * crewHour(n % 2 === 0 ? 1.5 : 2)
  }
  weekendGross += weekendShifts * input.supervisionPerDay * 0.5
  const weekends = Math.ceil(weekendShifts / 2)

  const recovered = slip * Math.min(1, Math.max(0, input.resequencePct / 100))
  const resequenceLeft = (slip - recovered) / SHIFT

  const scenarios = [
    build('overtime', 'Overtime', `${otHours.toFixed(1)} OT hrs at ${(otEff * 100).toFixed(0)}% output, ${otMultiplier.toFixed(2)}x pay`, otHours * crewHour(otMultiplier), days, 0, otEff),
    build('second-crew', 'Second crew', `${crewDays.toFixed(1)} shifts plus mobilization and a lead`, secondGross, crewDays, 0, NEW_CREW_FACTOR),
    build('weekend', 'Weekend push', `${weekendShifts} weekend shift${weekendShifts === 1 ? '' : 's'}: 1.5x first day, 2x second`, weekendGross, weekends * 7, 0, weekendEff),
    build('resequence', 'Re-sequence float work', `${input.resequencePct}% of the slip absorbed by work that is not critical`, baseline + input.resequenceCost, slipDays, resequenceLeft, 1),
    build('accept', 'Accept the delay', `${slipDays.toFixed(1)} days late against ${input.floatDays} days of float`, baseline, slipDays, slipDays, 1),
  ]
  const accept = scenarios[scenarios.length - 1]
  for (const row of scenarios) row.net = accept.total - row.total
  const best = scenarios.reduce((top, row) => (row.total < top.total - 1e-6 ? row : top), accept)
  return { scenarios, best, accept, savings: Math.max(0, best.net) }
}
