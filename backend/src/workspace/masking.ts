import type { Capability } from '../shared/typesOps'
import type { Collection, RecordValue } from './schemas'
import type { Scope } from './scope'

/**
 * Paths a caller cannot see without the capability. `lines[].laborRate` means that key on every item of lines.
 * Hidden numbers and strings come back as null, hidden lists as []. On the way in, a hidden field is put back from the
 * stored record, so a client that saves what it was given cannot blank or change it.
 */
interface Mask {
  cap: Capability
  paths: string[]
}

const COST_CODE_MONEY = ['budgetCost', 'laborBudget', 'burdenBudget', 'equipOwnBudget', 'equipOpBudget', 'permMatBudget', 'constMatBudget', 'subBudget', 'truckBudget']

const MASKS: Partial<Record<Collection, Mask[]>> = {
  laborClasses: [{ cap: 'see.pay', paths: ['baseRate', 'burdenPct'] }],
  timecards: [{ cap: 'see.pay', paths: ['laborRate', 'burdenPct', 'equipRate', 'lines[].laborRate', 'lines[].burdenPct', 'lines[].equipRate'] }],
  jobs: [
    { cap: 'see.cost', paths: [...COST_CODE_MONEY.map((key) => `costCodes[].${key}`), 'site.overheadPerDay', 'site.ldPerDay'] },
    { cap: 'see.margin', paths: ['contractValue'] },
    { cap: 'view.brief', paths: ['owner', 'startDate', 'site.endDate'] },
    { cap: 'view.progress', paths: ['costCodes[].budgetQty', 'costCodes[].budgetManhours', 'costCodes[].estProdRate'] },
  ],
  equipment: [{ cap: 'see.cost', paths: ['hourlyRate', 'ownershipRate', 'operatingRate'] }],
  equipmentClasses: [{ cap: 'see.cost', paths: ['ownershipRate', 'operatingRate'] }],
  materials: [{ cap: 'see.cost', paths: ['unitCost'] }],
  subcontractors: [{ cap: 'see.cost', paths: ['unitCost'] }],
  workOrders: [{ cap: 'see.cost', paths: ['partsCost', 'laborCost'] }],
  fuelEntries: [{ cap: 'see.cost', paths: ['cost'] }],
  tmTickets: [{ cap: 'see.cost', paths: ['labor[].rate', 'equipment[].rate', 'materials[].unitCost'] }],
  haulTickets: [{ cap: 'see.cost', paths: ['unitPrice'] }],
  gates: [{ cap: 'see.cost', paths: ['exposure'] }],
  changeOrders: [{ cap: 'see.margin', paths: ['amount'] }],
  savings: [{ cap: 'see.margin', paths: ['amount', 'detail'] }],
  voiceLog: [
    { cap: 'see.margin', paths: ['distilledFields[].values.amount', 'distilledFields[].values.contractValue', 'decisions[].values.amount', 'decisions[].values.contractValue'] },
    { cap: 'see.cost', paths: ['distilledFields[].values.hourlyRate', 'decisions[].values.hourlyRate'] },
  ],
  safety: [{ cap: 'page.safety', paths: ['attendees', 'notes'] }],
  users: [{ cap: 'do.admin', paths: ['email'] }],
}

const SETTINGS_MASKS: Record<string, Mask[]> = {
  company: [{ cap: 'see.margin', paths: ['defaultOverheadPct', 'defaultBondPct', 'defaultTaxPct', 'defaultProfitPct'] }],
  optimizer: [
    { cap: 'see.pay', paths: ['crewload.baseRate', 'crewload.burdenPct'] },
    { cap: 'see.cost', paths: ['takt.crewBurn', 'takt.downstreamBurn', 'pour.crewBurn', 'pour.costPerCy', 'crewload.equipBurn', 'crewload.overheadPerDay', 'crewload.ldPerDay', 'crewload.supervisionPerDay'] },
  ],
}

export function hiddenPaths(collection: Collection, id: string, scope: Pick<Scope, 'can'>, own: boolean): string[] {
  if (own && collection === 'safety') return []
  const masks = collection === 'settings' ? SETTINGS_MASKS[id] : MASKS[collection]
  return (masks ?? []).filter((mask) => !scope.can(mask.cap)).flatMap((mask) => mask.paths)
}

export const maskedCategories = (scope: Pick<Scope, 'can'>): ('pay' | 'margin' | 'cost')[] => (['pay', 'margin', 'cost'] as const).filter((name) => !scope.can(`see.${name}`))

const isObject = (value: unknown): value is RecordValue => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Calls visit for the object that holds the last key of the path, once per list item. Decisions have no id, so they pair by position. */
function walk(value: unknown, stored: unknown, path: string[], visit: (holder: RecordValue, key: string, stored: RecordValue | undefined) => void): void {
  if (!isObject(value)) return
  const [head, ...rest] = path
  const before = isObject(stored) ? stored : undefined
  if (!rest.length) {
    visit(value, head, before)
    return
  }
  if (!head.endsWith('[]')) {
    walk(value[head], before?.[head], rest, visit)
    return
  }
  const key = head.slice(0, -2)
  const items = value[key]
  if (!Array.isArray(items)) return
  const old = Array.isArray(before?.[key]) ? (before[key] as unknown[]) : []
  const byId = new Map(old.filter(isObject).filter((row) => row.id !== undefined).map((row) => [row.id, row]))
  items.forEach((item, index) => walk(item, isObject(item) && item.id !== undefined ? byId.get(item.id) : old[index], rest, visit))
}

export function maskValue(value: RecordValue, paths: string[]): RecordValue {
  if (!paths.length) return value
  const copy = structuredClone(value)
  for (const path of paths) {
    walk(copy, undefined, path.split('.'), (holder, key) => {
      if (key in holder) holder[key] = Array.isArray(holder[key]) ? [] : null
    })
  }
  return copy
}

/**
 * Puts hidden fields back from the stored record. For an item with no stored match (a new record or a new line) the
 * caller's own number stays. A null there means the client had nothing to send, so `blank` decides what to store.
 */
export function restoreHidden(value: RecordValue, stored: RecordValue | undefined, paths: string[], blank: (path: string, holder: RecordValue) => unknown): RecordValue {
  if (!paths.length) return value
  const copy = structuredClone(value)
  for (const path of paths) {
    walk(copy, stored, path.split('.'), (holder, key, before) => {
      if (before) {
        if (before[key] === undefined) delete holder[key]
        else holder[key] = before[key]
      } else if (holder[key] === null) {
        const next = blank(path, holder)
        if (next === undefined) delete holder[key]
        else holder[key] = next
      }
    })
  }
  return copy
}
