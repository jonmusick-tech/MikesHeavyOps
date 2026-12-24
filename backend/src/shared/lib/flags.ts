// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState, UserRole } from '../types'
import type { FlagReportKind, FlagSeverity, FlagStatus, GeoStamp, QualityFlag } from '../typesOps'
import { crewOf } from './crew'
import { uid } from './format'
import { fold } from './voice/text'

export const FLAG_KINDS: { id: FlagReportKind; en: string; es: string; hintEn: string; hintEs: string }[] = [
  { id: 'safety', en: 'Safety hazard', es: 'Peligro', hintEn: 'Someone could get hurt', hintEs: 'Alguien se puede lastimar' },
  { id: 'spec', en: 'Wrong spec', es: 'No es lo especificado', hintEn: 'Wrong material, size, or plan sheet', hintEs: 'Material, medida o plano equivocado' },
  { id: 'defect', en: 'Quality defect', es: 'Defecto de calidad', hintEn: 'Built, but not right', hintEs: 'Hecho, pero mal' },
  { id: 'rework', en: 'Rework needed', es: 'Hay que rehacer', hintEn: 'We are doing this twice', hintEs: 'Lo estamos haciendo dos veces' },
]

/** Hours to fix. Response is expected in a quarter of that. */
export const SLA_HOURS: Record<FlagSeverity, number> = { 'stop-work': 1, high: 8, medium: 24, low: 72 }

export const FLAG_STEPS: { id: FlagStatus; en: string; es: string }[] = [
  { id: 'new', en: 'Reported', es: 'Reportado' },
  { id: 'acknowledged', en: 'Seen', es: 'Visto' },
  { id: 'in-progress', en: 'Fixing', es: 'Arreglando' },
  { id: 'fixed', en: 'Fixed', es: 'Arreglado' },
  { id: 'verified', en: 'Verified', es: 'Verificado' },
]

const STOP = /cave.?in|collaps|no (?:box|shoring|harness)|sin (?:caja|arnes)|gas|electr|live wire|energized|struck|derrumbe|fuga|fell|falling|unprotected|bare trench/
const HIGH = /crack|leak|undermin|sharp|traffic|swing|backing|exposed|missing (?:guard|rebar|plate)|failed|wrong (?:pipe|rebar|mix|size|grade)|grieta|expuest|falta|equivocad/

/** Severity comes from the words used. A person can raise or lower it before sending. */
export function autoSeverity(kind: FlagReportKind, text: string): FlagSeverity {
  const words = fold(text)
  if (kind === 'safety') return STOP.test(words) ? 'stop-work' : HIGH.test(words) ? 'high' : 'medium'
  if (STOP.test(words)) return 'high'
  return HIGH.test(words) ? 'high' : kind === 'rework' ? 'medium' : 'low'
}

export function flagOwner(state: AppState, severity: FlagSeverity, taskId: string, jobId: string): { role: UserRole; name: string } {
  const task = state.tasks.find((row) => row.id === taskId)
  const crew = state.crews.find((row) => row.id === task?.crewId) ?? state.crews.find((row) => state.tasks.some((item) => item.crewId === row.id && item.jobId === jobId))
  const person = (id: string | undefined) => state.rateBook.employees.find((row) => row.id === id)?.name
  if (severity === 'stop-work' || severity === 'high' || !crew) {
    return { role: 'Superintendent', name: state.jobs.find((row) => row.id === jobId)?.site?.superName ?? state.rateBook.employees.find((row) => row.role === 'Superintendent')?.name ?? 'Superintendent' }
  }
  return { role: 'Site Boss', name: person(crew.foremanId) ?? 'Site boss' }
}

export interface FlagDraft {
  kind: FlagReportKind
  severity: FlagSeverity
  detail: string
  jobId: string
  taskId: string
  attachmentIds: string[]
  voiceId: string
  geo: GeoStamp | null
}

export function buildFlag(state: AppState, draft: FlagDraft, reporter: { id: string; name: string; role: string }, now = new Date()): QualityFlag {
  const owner = flagOwner(state, draft.severity, draft.taskId, draft.jobId)
  const at = now.toISOString()
  const first = draft.detail.trim().split(/[.!?\n]/)[0].slice(0, 90)
  const label = FLAG_KINDS.find((row) => row.id === draft.kind)?.en ?? 'Flag'
  return {
    id: uid('fg'),
    number: `Q-${String(state.flags.length + 101)}`,
    at,
    jobId: draft.jobId,
    taskId: draft.taskId,
    kind: draft.kind,
    severity: draft.severity,
    title: first || label,
    detail: draft.detail.trim(),
    reporterId: reporter.id,
    reportedBy: reporter.name,
    reportedRole: reporter.role,
    ownerRole: owner.role,
    ownerName: owner.name,
    dueAt: new Date(now.getTime() + SLA_HOURS[draft.severity] * 3_600_000).toISOString(),
    status: 'new',
    history: [{ at, by: reporter.name, status: 'new', note: '' }],
    attachmentIds: draft.attachmentIds,
    voiceId: draft.voiceId,
    taskRef: '',
    changeOrderRef: '',
    geo: draft.geo,
  }
}

export const isOpen = (flag: QualityFlag) => flag.status !== 'fixed' && flag.status !== 'verified'

export function hoursLeft(flag: QualityFlag, now = Date.now()): number {
  return (Date.parse(flag.dueAt) - now) / 3_600_000
}

export function slaLabel(flag: QualityFlag, now = Date.now()): string {
  if (!isOpen(flag)) return flag.status === 'verified' ? 'Closed' : 'Waiting on verification'
  const left = hoursLeft(flag, now)
  const minutes = Math.max(1, Math.round(Math.abs(left) * 60))
  const text = minutes >= 48 * 60 ? `${Math.round(minutes / 1440)} days` : minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes} min`
  return left < 0 ? `${text} overdue` : `${text} left`
}

/** Same kind of flag on the same job twice or more means the process is broken, not the person. */
export function repeatIssues(flags: QualityFlag[], min: number): { jobId: string; kind: FlagReportKind; count: number }[] {
  const counts = new Map<string, { jobId: string; kind: FlagReportKind; count: number }>()
  for (const flag of flags) {
    const key = `${flag.jobId}|${flag.kind}`
    const row = counts.get(key) ?? { jobId: flag.jobId, kind: flag.kind, count: 0 }
    counts.set(key, { ...row, count: row.count + 1 })
  }
  return [...counts.values()].filter((row) => row.count >= min).sort((a, b) => b.count - a.count)
}

export function reporterOf(state: AppState): { id: string; name: string; role: string } {
  if (state.previewRole === 'Day Worker') {
    const person = state.rateBook.employees.find((row) => row.id === state.actingEmployeeId)
    if (person) return { id: person.id, name: person.name, role: state.previewRole }
  }
  const user = state.users.find((row) => row.role === state.previewRole && row.active)
  const match = state.rateBook.employees.find((row) => row.name === user?.name)
  return { id: match?.id ?? user?.id ?? '', name: user?.name ?? state.previewRole, role: state.previewRole }
}

export function reporterCrewId(state: AppState): string {
  return crewOf(state, reporterOf(state).id)?.id ?? ''
}
