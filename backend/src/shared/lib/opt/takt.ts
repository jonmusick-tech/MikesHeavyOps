// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { SoilId, TaktInputs, TaskType } from '../../typesOps'

export interface Soil {
  id: SoilId
  label: string
  labelEs: string
  /** Share of heaped bucket actually filled. */
  fill: number
  /** Bank to loose volume growth. */
  swell: number
  /** Loose to compacted shrink against bank, used for backfill. */
  shrink: number
  /** Digging resistance. Scales cycle time harder on light machines. */
  hardness: number
  /** Tons per bank cubic yard. */
  density: number
}

export const SOILS: Soil[] = [
  { id: 'sand', label: 'Sand / loam', labelEs: 'Arena / tierra suelta', fill: 1.05, swell: 0.12, shrink: 0.05, hardness: 0, density: 1.4 },
  { id: 'clay', label: 'Clay', labelEs: 'Arcilla', fill: 1.0, swell: 0.3, shrink: 0.1, hardness: 0.15, density: 1.5 },
  { id: 'caliche', label: 'Caliche / hard-pan', labelEs: 'Caliche', fill: 0.75, swell: 0.45, shrink: 0.02, hardness: 0.9, density: 1.9 },
  { id: 'rock', label: 'Fractured rock', labelEs: 'Roca fracturada', fill: 0.6, swell: 0.5, shrink: -0.25, hardness: 1.6, density: 2.2 },
  { id: 'wet', label: 'Saturated / wet', labelEs: 'Suelo saturado', fill: 0.9, swell: 0.25, shrink: 0.1, hardness: 0.25, density: 1.7 },
]

export interface Machine {
  id: string
  label: string
  /** Matches make/model or name on the company roster. */
  match: RegExp
  tons: number
  bucketCy: number
  /** Trench buckets are limited by width: heaped CY per foot of bucket. */
  cyPerFt: number
  cycleSec: number
  maxDepthFt: number
  rate: number
  tasks: TaskType[]
}

export const MACHINES: Machine[] = [
  { id: 'mini', label: '5-ton mini excavator', match: /\b30[3-6]\b|mini ex/i, tons: 5.5, bucketCy: 0.18, cyPerFt: 0.09, cycleSec: 13, maxDepthFt: 11, rate: 68, tasks: ['trench', 'mass-ex', 'backfill'] },
  { id: 'midi', label: '8-ton midi excavator', match: /\b30[89]\b|\bkx080\b/i, tons: 8.8, bucketCy: 0.35, cyPerFt: 0.15, cycleSec: 14, maxDepthFt: 15, rate: 88, tasks: ['trench', 'mass-ex', 'backfill'] },
  { id: 'backhoe', label: 'Backhoe loader', match: /\b4[12]0\b|\b310\b|backhoe/i, tons: 8, bucketCy: 0.3, cyPerFt: 0.13, cycleSec: 18, maxDepthFt: 14, rate: 78, tasks: ['trench', 'backfill'] },
  { id: 'ex20', label: '22-ton excavator (320 class)', match: /\b320\b|\b210\b/i, tons: 22, bucketCy: 1.2, cyPerFt: 0.33, cycleSec: 16, maxDepthFt: 22, rate: 128, tasks: ['trench', 'mass-ex', 'backfill', 'haul'] },
  { id: 'ex36', label: '36-ton excavator (336 class)', match: /\b336\b|\b350\b/i, tons: 36, bucketCy: 2.1, cyPerFt: 0.5, cycleSec: 17, maxDepthFt: 26, rate: 147, tasks: ['trench', 'mass-ex', 'haul'] },
  { id: 'ex50', label: '50-ton excavator (349 class)', match: /\b349\b|\b470\b/i, tons: 50, bucketCy: 3.2, cyPerFt: 0.65, cycleSec: 19, maxDepthFt: 25, rate: 238, tasks: ['mass-ex', 'haul'] },
  { id: 'loader', label: 'Wheel loader (950 class)', match: /\b950\b|\b938\b|loader/i, tons: 20, bucketCy: 4.25, cyPerFt: 9, cycleSec: 38, maxDepthFt: 99, rate: 99, tasks: ['haul', 'backfill'] },
  { id: 'dozer', label: 'Dozer (D6 class)', match: /\bd6\b/i, tons: 23, bucketCy: 5.2, cyPerFt: 9, cycleSec: 48, maxDepthFt: 99, rate: 120, tasks: ['grading', 'backfill'] },
  { id: 'dozer8', label: 'Dozer (D8 class)', match: /\bd8\b/i, tons: 42, bucketCy: 11, cyPerFt: 9, cycleSec: 54, maxDepthFt: 99, rate: 232, tasks: ['grading'] },
]

export const TASK_TYPES: { id: TaskType; label: string }[] = [
  { id: 'trench', label: 'Trenching' },
  { id: 'mass-ex', label: 'Mass excavation' },
  { id: 'grading', label: 'Grading / push' },
  { id: 'backfill', label: 'Bedding & backfill' },
  { id: 'haul', label: 'Load & haul' },
]

const TRUCK_PAYLOAD_TONS = 20
const HAUL_MPH = 25
const SPOT_DUMP_MIN = 2.7
const SHIFT_HRS = 10
/** A machine sent over for one task still bills this much. */
const SHOW_UP_HRS = 2
const RENTAL_DELIVERY = 900
/** Hydraulic hammer or ripper: cuts digging resistance, costs a daily rental. */
const BREAKER = { hardnessCut: 0.55, ratePerHour: 65, delivery: 450 }

export function soilOf(id: SoilId): Soil {
  return SOILS.find((row) => row.id === id) ?? SOILS[0]
}

export function machineOf(id: string): Machine {
  return MACHINES.find((row) => row.id === id) ?? MACHINES[0]
}

export function bankVolume(input: TaktInputs): number {
  return input.taskType === 'trench' ? (input.lengthFt * input.widthFt * input.depthFt) / 27 : input.volumeBcy
}

export interface Production {
  machine: Machine
  bankCy: number
  bucketCy: number
  cycleSec: number
  cyclesPerHour: number
  /** Loose cubic yards the digging machine can move. */
  machineLcyHr: number
  machineBcyHr: number
  /** Trucks, when material is hauled off. */
  truckLcy: number
  passesPerTruck: number
  truckCycleMin: number
  loadMin: number
  matchFactor: number | null
  trucksForBalance: number
  truckBcyHr: number
  bcyPerHour: number
  limitedBy: 'machine' | 'trucks'
  hours: number
  reachable: boolean
  note: string
}

export function production(input: TaktInputs, machine: Machine, opts: { hardnessCut?: number; units?: number; trucks?: number } = {}): Production {
  const soil = soilOf(input.soil)
  const bankCy = bankVolume(input)
  const trenching = input.taskType === 'trench'
  const deep = trenching && input.depthFt >= 5
  const bucketCy = trenching ? Math.min(machine.bucketCy, machine.cyPerFt * Math.max(0.75, input.widthFt - 0.25)) : machine.bucketCy
  const hardness = soil.hardness * (1 - (opts.hardnessCut ?? 0))
  const resistance = 1 + hardness * Math.sqrt(20 / machine.tons)
  const depth = trenching || input.taskType === 'mass-ex' ? input.depthFt : 0
  const depthRatio = depth / machine.maxDepthFt
  const depthPenalty = 1 + Math.max(0, depthRatio - 0.4) * 1.2
  const cycleSec = machine.cycleSec * resistance * depthPenalty
  // 45-minute hour in a trench, 50 in open cut. Boxes and access cost another 15% at 5 ft and deeper.
  const efficiency = (trenching ? 0.75 : 0.83) * (deep ? 0.85 : 1)
  const cyclesPerHour = (3600 / cycleSec) * efficiency * (opts.units ?? 1)
  const perCycle = bucketCy * soil.fill
  const machineLcyHr = cyclesPerHour * perCycle
  // Backfill is measured in place, so it takes more bank yards to fill the hole.
  const demand = input.taskType === 'backfill' ? bankCy / (1 - soil.shrink) : bankCy
  const machineBcyHr = machineLcyHr / (1 + soil.swell)

  const looseTonsPerCy = soil.density / (1 + soil.swell)
  const truckLcy = Math.min(input.truckCy, TRUCK_PAYLOAD_TONS / looseTonsPerCy)
  const passesPerTruck = Math.max(1, Math.ceil(truckLcy / perCycle - 1e-6))
  const loadMin = (passesPerTruck * cycleSec) / 60 / (opts.units ?? 1)
  const truckCycleMin = loadMin + SPOT_DUMP_MIN + ((input.haulMiles * 2) / HAUL_MPH) * 60
  const hauling = input.haulOff || input.taskType === 'haul'
  const trucks = Math.max(0, opts.trucks ?? input.trucks)
  const matchFactor = hauling ? (trucks * loadMin) / truckCycleMin : null
  const trucksForBalance = Math.max(1, Math.ceil(truckCycleMin / loadMin - 1e-6))
  const truckBcyHr = hauling ? ((trucks * truckLcy * 60 * efficiency) / truckCycleMin) / (1 + soil.swell) : Infinity
  const reachable = depthRatio <= 1
  const bcyPerHour = Math.min(machineBcyHr, truckBcyHr)
  return {
    machine,
    bankCy,
    bucketCy,
    cycleSec,
    cyclesPerHour,
    machineLcyHr,
    machineBcyHr,
    truckLcy,
    passesPerTruck,
    truckCycleMin,
    loadMin,
    matchFactor,
    trucksForBalance,
    truckBcyHr,
    bcyPerHour,
    limitedBy: truckBcyHr < machineBcyHr ? 'trucks' : 'machine',
    hours: reachable && bcyPerHour > 0 ? demand / bcyPerHour : Infinity,
    reachable,
    note: reachable ? '' : `Max dig depth is ${machine.maxDepthFt} ft`,
  }
}

export interface TaktOption {
  id: 'booked' | 'upgrade' | 'support' | 'extend'
  label: string
  detail: string
  machineId: string
  hours: number
  machineCost: number
  crewCost: number
  idleCost: number
  extraCost: number
  total: number
  /** Dollars better (positive) or worse than running it as booked. */
  net: number
}

export interface TaktResult {
  booked: Production
  options: TaktOption[]
  best: TaktOption
  savings: number
  overrunHours: number
  achievedShare: number
}

/** Catalog classes the company already owns a working unit of. */
export function ownedClasses(units: { makeModel: string; name: string; status: string }[]): Set<string> {
  const live = units.filter((row) => row.status === 'Active' || row.status === 'PM Due')
  return new Set(MACHINES.filter((machine) => live.some((row) => machine.match.test(row.makeModel) || machine.match.test(row.name))).map((row) => row.id))
}

export function solveTakt(input: TaktInputs, owned?: Set<string>): TaktResult {
  const machine = machineOf(input.machineId)
  const booked = production(input, machine)
  const idle = (hours: number) => Math.min(SHIFT_HRS, Math.max(0, hours - input.bookedHours)) * input.downstreamBurn

  const build = (id: TaktOption['id'], label: string, detail: string, prod: Production, rate: number, extra: number, idleCost: number): TaktOption => {
    const machineCost = (id === 'upgrade' ? Math.max(SHOW_UP_HRS, prod.hours) : prod.hours) * rate
    const crewCost = prod.hours * input.crewBurn
    const total = machineCost + crewCost + idleCost + extra
    return { id, label, detail, machineId: prod.machine.id, hours: prod.hours, machineCost, crewCost, idleCost, extraCost: extra, total, net: 0 }
  }

  const options: TaktOption[] = [
    build('booked', 'Run it as booked', `${machine.label}. The crew behind it finds out when it runs late.`, booked, machine.rate, 0, idle(booked.hours)),
  ]

  const upgrades = MACHINES.filter((row) => row.id !== machine.id && row.tasks.includes(input.taskType))
    .map((row) => production(input, row))
    .filter((prod) => prod.reachable && prod.hours < booked.hours)
    .map((prod) => {
      const rental = owned && !owned.has(prod.machine.id) ? RENTAL_DELIVERY : 0
      const cost = input.swapCost + rental
      return build('upgrade', `Upgrade to ${prod.machine.label}`, `${prod.bcyPerHour.toFixed(0)} BCY/hr. $${cost.toLocaleString('en-US')} to swap iron${rental ? ', rental delivery included' : ''}`, prod, prod.machine.rate, cost, idle(prod.hours))
    })
    .sort((a, b) => a.total - b.total)
  if (upgrades[0]) options.push(upgrades[0])

  if (booked.reachable) {
    const soil = soilOf(input.soil)
    if (booked.limitedBy === 'trucks') {
      const trucks = booked.trucksForBalance
      const prod = production(input, machine, { trucks })
      const added = Math.max(0, trucks - input.trucks)
      options.push(build('support', `Add ${added} truck${added === 1 ? '' : 's'}`, `Brings the match factor to ${(prod.matchFactor ?? 0).toFixed(2)}`, prod, machine.rate + added * 92, 0, idle(prod.hours)))
    } else if (soil.hardness >= 0.9) {
      const prod = production(input, machine, { hardnessCut: BREAKER.hardnessCut })
      options.push(build('support', 'Add a hammer / ripper', `Breaks the ${soil.label.toLowerCase()} first. $${BREAKER.delivery} delivery plus $${BREAKER.ratePerHour}/hr`, prod, machine.rate + BREAKER.ratePerHour, BREAKER.delivery, idle(prod.hours)))
    } else {
      const prod = production(input, machine, { units: 2 })
      options.push(build('support', `Add a second ${machine.label}`, 'Two units working the same face, second operator included', prod, machine.rate * 2 + 49, input.swapCost, idle(prod.hours)))
    }
    if (booked.hours > input.bookedHours) {
      const over = booked.hours - input.bookedHours
      options.push(
        build('extend', 'Extend hours and warn the crew tonight', 'Overtime premium on the dig crew. The crew behind is rescheduled, losing about 25% of the gap', booked, machine.rate, over * input.crewBurn * 0.5, idle(booked.hours) * 0.25),
      )
    }
  }

  const base = options[0].total
  for (const row of options) row.net = Number.isFinite(base) ? base - row.total : row.id === 'booked' ? 0 : input.downstreamBurn * SHIFT_HRS
  const best = options.reduce((top, row) => (row.total < top.total ? row : top), options[0])
  return {
    booked,
    options,
    best,
    savings: Math.max(0, best.net),
    overrunHours: Math.max(0, booked.hours - input.bookedHours),
    achievedShare: booked.hours > 0 ? Math.min(1, input.bookedHours / booked.hours) : 1,
  }
}
