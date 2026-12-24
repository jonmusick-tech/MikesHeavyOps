// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type {
  Activity,
  AppState,
  BidItem,
  BidItemTotals,
  CostBreakdown,
  CostCode,
  CostCodeActuals,
  CostFlag,
  Equipment,
  Estimate,
  EstimateTotals,
  Job,
  ProdMode,
  Resource,
  TimeCard,
  TimeCardLine,
  TmTicket,
} from '../types'

export function emptyBreakdown(): CostBreakdown {
  return {
    labor: 0,
    burden: 0,
    equipOwn: 0,
    equipOp: 0,
    permMat: 0,
    constMat: 0,
    subcontract: 0,
    trucking: 0,
    direct: 0,
    manhours: 0,
  }
}

export function resourceExtended(resource: Resource): number {
  if (resource.kind === 'Labor') {
    return resource.qty * resource.unitCost * (1 + resource.burdenPct / 100)
  }
  if (resource.kind === 'Equipment') {
    return resource.qty * (resource.ownershipRate + resource.operatingRate)
  }
  return resource.qty * resource.unitCost
}

export function addResource(target: CostBreakdown, resource: Resource): void {
  const extended = resourceExtended(resource)
  target.direct += extended
  if (resource.kind === 'Labor') {
    target.labor += resource.qty * resource.unitCost
    target.burden += resource.qty * resource.unitCost * (resource.burdenPct / 100)
    target.manhours += resource.qty
  } else if (resource.kind === 'Equipment') {
    target.equipOwn += resource.qty * resource.ownershipRate
    target.equipOp += resource.qty * resource.operatingRate
  } else if (resource.kind === 'Permanent Material') {
    target.permMat += extended
  } else if (resource.kind === 'Construction Material') {
    target.constMat += extended
  } else if (resource.kind === 'Subcontract') {
    target.subcontract += extended
  } else {
    target.trucking += extended
  }
}

export function activityBreakdown(activity: Activity): CostBreakdown {
  const totals = emptyBreakdown()
  for (const resource of activity.resources) addResource(totals, resource)
  return totals
}

export function bidItemBreakdown(item: BidItem): CostBreakdown {
  const totals = emptyBreakdown()
  for (const activity of item.activities) {
    const part = activityBreakdown(activity)
    totals.labor += part.labor
    totals.burden += part.burden
    totals.equipOwn += part.equipOwn
    totals.equipOp += part.equipOp
    totals.permMat += part.permMat
    totals.constMat += part.constMat
    totals.subcontract += part.subcontract
    totals.trucking += part.trucking
    totals.direct += part.direct
    totals.manhours += part.manhours
  }
  return totals
}

export function markupFactor(estimate: Estimate): number {
  return 1 + (estimate.bondPct + estimate.overheadPct + estimate.profitPct) / 100
}

export function bidItemTotals(estimate: Estimate, item: BidItem): BidItemTotals {
  const cost = bidItemBreakdown(item)
  const share = estimate.bidItems.reduce((sum, row) => sum + bidItemBreakdown(row).direct, 0) || 1
  const indirectShare = estimate.indirects * (cost.direct / share)
  const material = cost.permMat + cost.constMat
  const taxShare = material * ((estimate.taxPct ?? 0) / 100)
  const marked = (cost.direct + indirectShare) * markupFactor(estimate) + taxShare
  const balancedUnit = item.quantity > 0 ? marked / item.quantity : 0
  const unitBid = !estimate.balanced && item.unbalancedUnitPrice != null ? item.unbalancedUnitPrice : balancedUnit
  const bidPrice = unitBid * item.quantity
  return {
    ...cost,
    quantity: item.quantity,
    unitDirect: item.quantity > 0 ? cost.direct / item.quantity : 0,
    bidPrice,
    unitBid,
  }
}

export function estimateTotals(estimate: Estimate): EstimateTotals {
  const cost = emptyBreakdown()
  let bidTotal = 0
  for (const item of estimate.bidItems) {
    const row = bidItemTotals(estimate, item)
    cost.labor += row.labor
    cost.burden += row.burden
    cost.equipOwn += row.equipOwn
    cost.equipOp += row.equipOp
    cost.permMat += row.permMat
    cost.constMat += row.constMat
    cost.subcontract += row.subcontract
    cost.trucking += row.trucking
    cost.direct += row.direct
    cost.manhours += row.manhours
    bidTotal += row.bidPrice
  }
  const base = cost.direct + estimate.indirects
  const bond = base * (estimate.bondPct / 100)
  const overhead = base * (estimate.overheadPct / 100)
  const profit = base * (estimate.profitPct / 100)
  const tax = (cost.permMat + cost.constMat) * ((estimate.taxPct ?? 0) / 100)
  return {
    ...cost,
    indirects: estimate.indirects,
    bond,
    overhead,
    tax,
    profit,
    markup: bond + overhead + profit + tax,
    bidTotal,
  }
}

export function crewHoursFromProd(quantity: number, mode: ProdMode, rate: number, shiftHrs: number): number {
  if (rate <= 0 || quantity <= 0) return 0
  if (mode === 'UH') return quantity / rate
  return (quantity / rate) * shiftHrs
}

export function prodRateFromHours(quantity: number, mode: ProdMode, hours: number, shiftHrs: number): number {
  if (hours <= 0 || quantity <= 0) return 0
  if (mode === 'UH') return quantity / hours
  const shifts = hours / Math.max(shiftHrs, 0.01)
  return quantity / Math.max(shifts, 0.01)
}

export function scaleCrewResources(activity: Activity, nextHours: number): Resource[] {
  const prev = activity.crewHours
  if (prev <= 0) return activity.resources
  const factor = nextHours / prev
  return activity.resources.map((resource) => (resource.crewTied ? { ...resource, qty: resource.qty * factor } : resource))
}

export function lineLaborCost(line: TimeCardLine, card: TimeCard): number {
  const rate = line.laborRate || card.laborRate
  const burden = (line.burdenPct || card.burdenPct) / 100
  return (line.regularHrs * rate + line.otHrs * rate * 1.5 + line.dtHrs * rate * 2) * (1 + burden)
}

export function lineEquipCost(line: TimeCardLine, card: TimeCard): number {
  const rate = line.equipRate || card.equipRate
  return line.equipHrs * rate
}

export function tmTicketTotal(ticket: TmTicket): number {
  const labor = ticket.labor.reduce((sum, row) => sum + row.hours * row.rate, 0)
  const equipment = ticket.equipment.reduce((sum, row) => sum + row.hours * row.rate, 0)
  const materials = ticket.materials.reduce((sum, row) => sum + row.qty * row.unitCost, 0)
  return labor + equipment + materials
}

export function jobActuals(job: Job, state: Pick<AppState, 'timecards' | 'tmTickets'>): Map<string, CostCodeActuals> {
  const map = new Map<string, CostCodeActuals>()
  for (const code of job.costCodes) {
    map.set(code.id, blankActuals(code))
  }
  for (const card of state.timecards.filter((row) => row.jobId === job.id)) {
    for (const line of card.lines) {
      const current = map.get(line.costCodeId)
      if (!current) continue
      const laborHrs = line.regularHrs + line.otHrs + line.dtHrs
      const laborCost = lineLaborCost(line, card)
      const equipCost = lineEquipCost(line, card)
      current.qtyInstalled += line.qtyInstalled
      current.laborHrs += laborHrs
      current.laborCost += laborCost
      current.equipHrs += line.equipHrs
      current.equipCost += equipCost
      current.actualCost += laborCost + equipCost
    }
  }
  for (const ticket of state.tmTickets.filter((row) => row.jobId === job.id && row.status === 'Approved')) {
    const current = map.get(ticket.costCodeId)
    if (!current) continue
    current.actualCost += tmTicketTotal(ticket)
  }
  for (const code of job.costCodes) {
    const row = map.get(code.id)
    if (!row) continue
    finalizeActuals(code, row)
  }
  return map
}

function blankActuals(code: CostCode): CostCodeActuals {
  return {
    qtyInstalled: 0,
    laborHrs: 0,
    laborCost: 0,
    equipHrs: 0,
    equipCost: 0,
    actualCost: 0,
    pctComplete: 0,
    earnedValue: 0,
    projectedCost: code.budgetCost,
    costVariance: 0,
    actualProdRate: 0,
    budgetUnitCost: code.budgetQty > 0 ? code.budgetCost / code.budgetQty : 0,
    actualUnitCost: 0,
    flag: 'green',
  }
}

function finalizeActuals(code: CostCode, row: CostCodeActuals): void {
  row.pctComplete = code.budgetQty > 0 ? Math.min(row.qtyInstalled / code.budgetQty, 1.5) : 0
  const installedShare = Math.min(row.pctComplete, 1.25)
  const installedMaterials = installedShare * (code.permMatBudget + code.constMatBudget + code.subBudget + code.truckBudget)
  row.actualCost += installedMaterials
  row.earnedValue = Math.min(row.pctComplete, 1) * code.budgetCost
  row.projectedCost = row.pctComplete > 0.02 ? row.actualCost / Math.min(row.pctComplete, 1) : code.budgetCost
  row.costVariance = row.earnedValue - row.actualCost
  row.actualProdRate = row.laborHrs > 0 ? row.qtyInstalled / row.laborHrs : 0
  row.budgetUnitCost = code.budgetQty > 0 ? code.budgetCost / code.budgetQty : 0
  row.actualUnitCost = row.qtyInstalled > 0 ? row.actualCost / row.qtyInstalled : 0
  row.flag = flagFor(code, row)
}

function flagFor(code: CostCode, row: CostCodeActuals): CostFlag {
  if (row.pctComplete < 0.02 && row.actualCost <= 0) return 'green'
  if (row.actualCost > code.budgetCost && row.pctComplete < 0.98) return 'red'
  if (row.projectedCost > code.budgetCost * 1.05) return 'red'
  if (row.projectedCost > code.budgetCost * 0.98 || row.actualCost > row.earnedValue * 1.04) {
    return 'amber'
  }
  return 'green'
}

export function jobRollup(job: Job, state: Pick<AppState, 'timecards' | 'tmTickets'>) {
  const actuals = jobActuals(job, state)
  let budget = 0
  let actual = 0
  let earned = 0
  let projected = 0
  let qtyBudget = 0
  let qtyDone = 0
  for (const code of job.costCodes) {
    const row = actuals.get(code.id)
    budget += code.budgetCost
    qtyBudget += code.budgetQty
    if (!row) continue
    actual += row.actualCost
    earned += row.earnedValue
    projected += row.projectedCost
    qtyDone += row.qtyInstalled
  }
  return {
    budget,
    actual,
    earned,
    projected,
    variance: earned - actual,
    profitVariance: job.contractValue - projected,
    pctComplete: budget > 0 ? earned / budget : 0,
    qtyBudget,
    qtyDone,
    actuals,
  }
}

export function costCodeFromBidItem(item: BidItem, estimate: Estimate): CostCode {
  const totals = bidItemTotals(estimate, item)
  const activity = item.activities[0]
  return {
    id: `cc-${item.id}`,
    code: item.number,
    description: item.description,
    unit: item.unit,
    budgetQty: item.quantity,
    budgetCost: Math.round(totals.direct * 100) / 100,
    budgetManhours: totals.manhours,
    estProdRate: activity?.prodRate ?? 0,
    estCrew: activity?.crewCode ?? '',
    laborBudget: totals.labor,
    burdenBudget: totals.burden,
    equipOwnBudget: totals.equipOwn,
    equipOpBudget: totals.equipOp,
    permMatBudget: totals.permMat,
    constMatBudget: totals.constMat,
    subBudget: totals.subcontract,
    truckBudget: totals.trucking,
  }
}

export function equipmentHourlyRate(unit: Equipment): number {
  return unit.hourlyRate || unit.ownershipRate + unit.operatingRate
}

export function pmDue(unit: Equipment): boolean {
  return unit.status !== 'Retired' && unit.hourMeter - unit.lastPmHours >= unit.pmInterval
}

export function effectiveEquipmentStatus(unit: Equipment): Equipment['status'] {
  if (unit.status === 'Retired' || unit.status === 'Down') return unit.status
  if (pmDue(unit)) return 'PM Due'
  return 'Active'
}
