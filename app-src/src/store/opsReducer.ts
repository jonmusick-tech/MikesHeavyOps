import type { AppState } from '../types'
import { defaultRbac } from '../lib/rbac'
import { applyRecords } from '../services/remoteStore'
import type { StoreAction } from './actions'

/** v2 slice. Returns null when the action belongs to the original reducer. */
export function opsReducer(state: AppState, action: StoreAction): AppState | null {
  switch (action.type) {
    case 'saveTask': {
      const exists = state.tasks.some((row) => row.id === action.task.id)
      return { ...state, tasks: exists ? state.tasks.map((row) => (row.id === action.task.id ? action.task : row)) : [...state.tasks, action.task] }
    }
    case 'patchTask':
      return { ...state, tasks: state.tasks.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)) }
    case 'setTaskStatus':
      return {
        ...state,
        tasks: state.tasks.map((row) => {
          if (row.id !== action.id) return row
          return {
            ...row,
            status: action.status,
            startedAt: action.status === 'in-progress' ? (row.startedAt ?? action.at) : row.startedAt,
            finishedAt: action.status === 'done' ? action.at : undefined,
          }
        }),
      }
    case 'deleteTask':
      return {
        ...state,
        tasks: state.tasks.filter((row) => row.id !== action.id).map((row) => (row.dependsOn.includes(action.id) ? { ...row, dependsOn: row.dependsOn.filter((id) => id !== action.id) } : row)),
      }
    case 'addGate':
      return { ...state, gates: [...state.gates, action.gate] }
    case 'patchGate':
      return { ...state, gates: state.gates.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)) }
    case 'patchTicket':
      return { ...state, haulTickets: state.haulTickets.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)) }
    case 'appendVoice':
      return state.voiceLog.some((row) => row.id === action.record.id) ? state : { ...state, voiceLog: [...state.voiceLog, action.record] }
    case 'resolveVoice':
      return { ...state, voiceLog: state.voiceLog.map((row) => (row.id === action.recordId ? { ...row, resolutions: [...row.resolutions, action.resolution] } : row)) }
    case 'decideVoice':
      return { ...state, voiceLog: state.voiceLog.map((row) => (row.id === action.recordId ? { ...row, decisions: [...row.decisions, action.decision] } : row)) }
    case 'addNotices':
      return { ...state, notices: [...state.notices, ...action.notices].slice(-200) }
    case 'bankSavings':
      return { ...state, savings: [...state.savings.filter((row) => row.key !== action.entry.key), action.entry] }
    case 'removeSavings':
      return { ...state, savings: state.savings.filter((row) => row.id !== action.id) }
    case 'setOptimizer':
      return { ...state, optimizer: { ...state.optimizer, ...action.patch } }
    case 'mergeRemote':
      return applyRecords(state, action.rows)
    case 'setSite':
      return { ...state, company: { ...state.company, lat: action.lat, lon: action.lon } }
    case 'signJsa':
      return { ...state, jsaSigned: { ...state.jsaSigned, [action.key]: action.at } }
    case 'setActing':
      return { ...state, actingEmployeeId: action.employeeId }
    case 'setWorkerLang':
      return { ...state, workerLang: action.lang }
    case 'setRbac': {
      const held = state.rbac[action.role].filter((cap) => cap !== action.capability)
      return { ...state, rbac: { ...state.rbac, [action.role]: action.allowed ? [...held, action.capability] : held } }
    }
    case 'resetRbac':
      return { ...state, rbac: defaultRbac() }
    case 'raiseFlag':
      return { ...state, flags: [action.flag, ...state.flags] }
    case 'moveFlag':
      return { ...state, flags: state.flags.map((row) => (row.id === action.id ? { ...row, status: action.status, history: [...row.history, { at: action.at, by: action.by, status: action.status, note: action.note }] } : row)) }
    case 'linkFlag':
      return { ...state, flags: state.flags.map((row) => (row.id === action.id ? { ...row, ...action.patch } : row)) }
    case 'addAttachment':
      return state.attachments.some((row) => row.id === action.attachment.id) ? state : { ...state, attachments: [...state.attachments, action.attachment] }
    case 'linkAttachment':
      return { ...state, attachments: state.attachments.map((row) => (row.id === action.id ? { ...row, links: { ...row.links, ...action.links } } : row)) }
    case 'saveHarness':
      return {
        ...state,
        harness: { ...state.harness, [action.config.id]: action.config },
        harnessHistory: [...state.harnessHistory, { at: action.at, by: action.by, note: action.note, config: action.config }],
      }
    case 'addBriefing':
      return { ...state, briefings: [action.briefing, ...state.briefings].slice(0, 60) }
    case 'meter':
      return { ...state, usage: [...state.usage, ...action.events].slice(-2000) }
    case 'clockIn':
      return state.shifts.some((row) => row.employeeId === action.shift.employeeId && !row.clockOut) ? state : { ...state, shifts: [...state.shifts, action.shift] }
    case 'clockOut':
      return { ...state, shifts: state.shifts.map((row) => (row.id === action.id && !row.clockOut ? { ...row, clockOut: action.at, outGeo: row.mode === 'fleet-only' ? null : action.geo } : row)) }
    case 'breadcrumb':
      if (state.locationPolicy.mode !== 'active-breadcrumbs') return state
      return { ...state, shifts: state.shifts.map((row) => (row.id === action.id && !row.clockOut ? { ...row, breadcrumbs: [...row.breadcrumbs, action.point].slice(-120) } : row)) }
    case 'setLocationPolicy':
      return { ...state, locationPolicy: action.policy }
    case 'setSpendCaps':
      return { ...state, spendCaps: action.caps }
    case 'setEconomics':
      return { ...state, economics: { ...state.economics, ...action.patch } }
    case 'ackSync':
      return action.seq > state.syncedSeq ? { ...state, syncedSeq: action.seq } : state
    default:
      return null
  }
}

/** Evidence outlives a reset or restore: entries already on this device are merged back in. */
export function keepEvidence(prev: AppState, next: AppState): AppState {
  const known = new Set(next.voiceLog.map((row) => row.id))
  return {
    ...next,
    voiceLog: [...next.voiceLog, ...prev.voiceLog.filter((row) => !known.has(row.id))].sort((a, b) => a.timestampIso.localeCompare(b.timestampIso)),
    audit: prev.audit.length ? prev.audit : next.audit,
    syncedSeq: prev.audit.length ? prev.syncedSeq : next.syncedSeq,
  }
}
