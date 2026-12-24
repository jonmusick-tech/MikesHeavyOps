import type { StoreAction } from '../store/actions'
import type { AppState } from '../types'
import type { AuditEvent } from '../typesOps'
import { money, uid } from './format'

/** cyrb53. Detects accidental or casual edits to the log; it is not a cryptographic signature. */
export function digest(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36).padStart(11, '0')
}

function hashOf(row: Omit<AuditEvent, 'hash'>): string {
  return digest([row.seq, row.at, row.actor, row.role, row.type, row.summary, row.prev].join('|'))
}

export function appendAudit(log: AuditEvent[], entry: Pick<AuditEvent, 'at' | 'actor' | 'role' | 'type' | 'summary'>): AuditEvent[] {
  const last = log[log.length - 1]
  const row = { ...entry, seq: (last?.seq ?? 0) + 1, prev: last?.hash ?? 'genesis' }
  return [...log, { ...row, hash: hashOf(row) }]
}

/** Sequence of the first broken link, or null when the chain is intact. */
export function verifyAudit(log: AuditEvent[]): number | null {
  for (let i = 0; i < log.length; i += 1) {
    const { hash, ...rest } = log[i]
    if (rest.prev !== (log[i - 1]?.hash ?? 'genesis') || hash !== hashOf(rest)) return rest.seq
  }
  return null
}

/** Actions fired per keystroke. They log once a minute per record instead of once per character. */
const COALESCED = new Set<StoreAction['type']>([
  'updateCompany',
  'updateEstimate',
  'updateBidItem',
  'updateActivity',
  'updateResource',
  'updateJob',
  'updateCostCode',
  'saveEmployee',
  'saveLaborClass',
  'saveEquipmentClass',
  'saveMaterial',
  'saveSubcontractor',
])

export function shouldCoalesce(log: AuditEvent[], type: StoreAction['type'], summary: string, at: string): boolean {
  if (!COALESCED.has(type)) return false
  const last = log[log.length - 1]
  return Boolean(last && last.type === type && last.summary === summary && Date.parse(at) - Date.parse(last.at) < 60_000)
}

export function describeAction(action: StoreAction, state: AppState): string | null {
  const job = (id: string) => state.jobs.find((row) => row.id === id)?.number ?? 'job'
  const unit = (id: string) => state.equipment.find((row) => row.id === id)?.code ?? 'unit'
  const task = (id: string) => state.tasks.find((row) => row.id === id)?.title ?? 'task'
  const est = (id: string) => state.estimates.find((row) => row.id === id)?.number ?? 'estimate'
  switch (action.type) {
    case 'reset':
      return 'Demo data restored'
    case 'blank':
      return 'Workspace cleared'
    case 'hydrate':
      return `Workspace restored from ${action.source ?? 'backup'}`
    case 'updateCompany':
      return 'Company profile edited'
    case 'createEstimate':
      return `Estimate ${action.estimate.number} created`
    case 'updateEstimate':
    case 'updateBidItem':
    case 'updateActivity':
    case 'updateResource':
      return `Estimate ${est('id' in action ? action.id : action.estimateId)} edited`
    case 'deleteEstimate':
      return `Estimate ${est(action.id)} deleted`
    case 'convertWonBid':
      return `Estimate ${est(action.estimateId)} converted to a job`
    case 'createJob':
      return `Job ${action.job.number} ${action.job.name} created`
    case 'updateJob':
      return `Job ${job(action.id)} edited`
    case 'updateCostCode':
      return `Job ${job(action.jobId)} cost codes edited`
    case 'addCostCode':
      return `Cost code ${action.costCode.code} added to ${job(action.jobId)}`
    case 'deleteJob':
      return `Job ${job(action.id)} deleted`
    case 'saveTimecard': {
      const hours = action.card.lines.reduce((sum, line) => sum + line.regularHrs + line.otHrs + line.dtHrs, 0)
      return `Timecard posted to ${job(action.card.jobId)} for ${action.card.date} (${hours} hrs)`
    }
    case 'deleteTimecard':
      return 'Timecard deleted'
    case 'saveFieldNote':
      return `Diary note saved on ${job(action.note.jobId)}`
    case 'deleteFieldNote':
      return 'Diary note deleted'
    case 'saveTmTicket':
      return `T&M ticket ${action.ticket.number} saved`
    case 'addChangeOrder':
      return `${action.order.number} drafted: ${action.order.title}`
    case 'updateChangeOrder':
      return `Change order ${state.changeOrders.find((row) => row.id === action.id)?.number ?? ''} edited`
    case 'setChangeStatus':
      return `${state.changeOrders.find((row) => row.id === action.id)?.number ?? 'Change order'} set to ${action.status}`
    case 'deleteChangeOrder':
      return `${state.changeOrders.find((row) => row.id === action.id)?.number ?? 'Change order'} deleted`
    case 'saveDispatch':
      return `${action.assignment.resourceName} dispatched to ${job(action.assignment.jobId)} on ${action.assignment.date}`
    case 'moveDispatch':
      return `Dispatch card moved to ${job(action.jobId)} on ${action.date}`
    case 'deleteDispatch':
      return 'Dispatch card removed'
    case 'copyDispatchDay':
      return `Dispatch copied from ${action.fromDate} to ${action.toDate}`
    case 'saveEquipment':
      return `Equipment ${action.unit.code} saved`
    case 'updateEquipment':
      return action.patch.status ? `${unit(action.id)} marked ${action.patch.status}` : `${unit(action.id)} edited`
    case 'retireEquipment':
      return `${unit(action.id)} retired`
    case 'saveWorkOrder':
      return `${action.order.number} saved for ${unit(action.order.equipmentId)}`
    case 'setWorkOrderStatus':
      return `${state.workOrders.find((row) => row.id === action.id)?.number ?? 'Work order'} set to ${action.status}`
    case 'saveSafety':
      return `${action.record.kind} recorded: ${action.record.topic}`
    case 'closeSafety':
      return 'Safety item closed'
    case 'deleteSafety':
      return 'Safety record deleted'
    case 'saveEmployee':
      return `Employee ${state.rateBook.employees.some((row) => row.id === action.row.id) ? 'record' : action.row.name} saved`
    case 'saveUser':
      return `User ${action.row.name} saved as ${action.row.role}`
    case 'setModuleEnabled':
      return `Module ${action.moduleId} turned ${action.enabled ? 'on' : 'off'}`
    case 'setPreviewRole':
      return `Switched to ${action.role} view`
    case 'saveTask':
      return `Task saved: ${action.task.title}`
    case 'patchTask':
      return `Task updated: ${task(action.id)}${action.reason ? ` (${action.reason})` : ''}`
    case 'deleteTask':
      return `Task deleted: ${task(action.id)}`
    case 'setTaskStatus':
      return `${task(action.id)}: ${action.status}`
    case 'patchGate':
      return `Readiness gate updated: ${state.gates.find((row) => row.id === action.id)?.title ?? ''}`
    case 'patchTicket':
      return `Haul ticket ${action.patch.status ?? 'updated'}`
    case 'appendVoice':
      return `Voice note captured, ${action.record.rawTranscript.length} characters, digest ${digest(action.record.rawTranscript)}`
    case 'resolveVoice':
      return `Voice flag confirmed as "${action.resolution.value}"`
    case 'decideVoice':
      return `Voice proposal ${action.decision.status}`
    case 'addNotices':
      return `${action.notices.length} dispatch sheet${action.notices.length === 1 ? '' : 's'} prepared for ${action.notices[0]?.date ?? ''}`
    case 'bankSavings':
      return `Savings booked: ${action.entry.title} ${money(action.entry.amount)}`
    case 'removeSavings':
      return 'Booked savings removed'
    case 'signJsa':
      return 'JSA signed'
    case 'raiseFlag':
      return `${action.flag.number} raised (${action.flag.severity}): ${action.flag.title}`
    case 'moveFlag':
      return `${state.flags.find((row) => row.id === action.id)?.number ?? 'Flag'} moved to ${action.status}${action.note ? `: ${action.note}` : ''}`
    case 'linkFlag':
      return `${state.flags.find((row) => row.id === action.id)?.number ?? 'Flag'} converted to ${action.patch.changeOrderRef ? 'a change-order draft' : 'a corrective task'}`
    case 'addAttachment':
      return `Evidence added: ${action.attachment.name}, SHA-256 ${action.attachment.sha256?.slice(0, 16) ?? 'unavailable'}`
    case 'saveHarness':
      return `${action.config.title} harness saved as v${action.config.version}: ${action.note}`
    case 'addBriefing':
      return `Briefing prepared: ${action.briefing.title}`
    case 'clockIn':
      return `Clocked in on ${job(action.shift.jobId)}${action.shift.inGeo ? ' with a location reading' : ', no location'}`
    case 'clockOut':
      return 'Clocked out. Location capture stopped'
    case 'setLocationPolicy':
      return `Location policy set to ${action.policy.mode}, ${action.policy.retentionDays}-day retention`
    case 'setSpendCaps':
      return `Spend caps set to ${money(action.caps.dailyUsd)} a day and ${money(action.caps.monthlyUsd)} a month`
    case 'setRbac':
      return `${action.role}: ${action.capability} ${action.allowed ? 'granted' : 'removed'}`
    case 'resetRbac':
      return 'Permission matrix reset to defaults'
    default:
      return null
  }
}

export function voiceId(): string {
  return uid('vx')
}
