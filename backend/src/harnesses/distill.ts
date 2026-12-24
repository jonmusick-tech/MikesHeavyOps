import { createHash } from 'node:crypto'
import { z } from 'zod'
import { distill, type DistillResult } from '../shared/lib/voice/distill'
import { findNumbers } from '../shared/lib/voice/numbers'
import type { AppState } from '../shared/types'
import type { DistilledField, DistilledKind, FieldValues, HarnessConfig, ModelTier, TranscriptFlag } from '../shared/typesOps'
import { addWorkdays, inTimezone, localDate } from '../time'
import type { AiGateway, Caller } from './gateway'
import type { ProposalStore } from './ports'

const id = z.string().max(120)
const words = z.string().max(300)
const amount = z.number().min(-1e9).max(1e9)
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const confidence = z.number().min(0).max(1)
const status = z.enum(['ready', 'in-progress', 'paused', 'blocked', 'delayed', 'done'])
const field = <K extends DistilledKind, V extends z.ZodRawShape>(kind: K, values: V) => z.strictObject({ kind: z.literal(kind), confidence, values: z.strictObject(values) })

/**
 * What the model may propose. There is no dollar amount on a change order: the server prices those from the tenant's
 * rates, which the model never sees.
 */
export const modelOutputSchema = z.strictObject({
  pairedEnglish: z.string().max(12_000),
  pairedSpanish: z.string().max(12_000),
  fields: z.array(z.discriminatedUnion('kind', [
    field('task-update', { taskId: id, status, delayHrs: amount, reason: words }),
    field('hours', { employeeId: id, hours: amount, ot: amount, equipmentId: id, taskId: id, date: day }),
    field('absence', { employeeId: id, reason: words, date: day }),
    field('equipment-status', { equipmentId: id, status: z.enum(['Down', 'Active']), issue: words }),
    field('equipment-assign', { equipmentId: id, taskId: id, replaceId: id }),
    field('material-installed', { taskId: id, material: words, qty: amount, unit: words }),
    field('material-need', { item: words, qty: amount, unit: z.enum(['EA', 'CY', 'TON', 'LOADS', 'LF']), needBy: day, needHour: amount, taskId: id }),
    field('delay', { cause: words, note: words, taskId: id }),
    field('change-order', { title: words, people: amount, hours: amount, equipmentId: id, directedBy: words }),
    field('safety', { kind: z.enum(['Near Miss', 'Incident']), topic: words, severity: z.enum(['Low', 'Medium', 'High']) }),
  ])).max(20),
  flags: z.array(z.strictObject({ kind: z.enum(['number', 'unit', 'meridiem', 'homophone', 'glossary', 'name', 'equipment', 'task']), heard: words, suggestion: words, reason: words, confidence })).max(20),
})

export type ModelOutput = z.output<typeof modelOutputSchema>

/** Highest value a person could mean. Anything past it is a mishearing or an attack, so it is capped and flagged. */
const RANGES: Record<string, [number, number]> = { hours: [0, 24], ot: [0, 24], delayHrs: [0, 200], qty: [0, 100_000], people: [0, 200], needHour: [0, 24] }

/** The one that makes the proposal mean something. Without it the proposal is dropped, not kept with a blank. */
const REQUIRED_ID: Partial<Record<DistilledKind, string>> = { 'task-update': 'taskId', hours: 'employeeId', absence: 'employeeId', 'equipment-status': 'equipmentId', 'equipment-assign': 'equipmentId' }
const SUBJECT: Partial<Record<DistilledKind, string>> = { ...REQUIRED_ID, 'material-need': 'item' }

/** Model proposals sit below the 0.92 the app treats as sure, so a person always looks. */
const MODEL_CONFIDENCE = 0.8

const clean = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim()

/** A link that nobody said is a sign the text was steered, so the deterministic wording is used instead. */
const invents = (text: string, transcript: string) => (text.match(/https?:\/\/\S+|www\.\S+/gi) ?? []).some((link) => !transcript.includes(link))

/**
 * Folds validated model output into the deterministic result. The deterministic fields and flags always survive as they
 * are. The model can add proposals and flags. It cannot edit one, remove one, or raise its own confidence.
 */
export function mergeModel(base: DistillResult, model: ModelOutput, transcript: string, state: AppState): DistillResult {
  const known: Record<string, Set<string>> = {
    taskId: new Set(state.tasks.map((row) => row.id)),
    employeeId: new Set(state.rateBook.employees.map((row) => row.id)),
    equipmentId: new Set(state.equipment.map((row) => row.id)),
    replaceId: new Set(state.equipment.map((row) => row.id)),
  }
  const spoken = new Set(findNumbers(transcript).map((row) => row.value))
  const fields: DistilledField[] = [...base.fields]
  const flags: TranscriptFlag[] = [...base.flags]
  const addFlag = (flag: Omit<TranscriptFlag, 'id'>) => flags.push({ ...flag, id: `m${flags.length + 1}` })

  for (const item of model.fields) {
    const values: FieldValues = {}
    const doubtful: { key: string; heard: number }[] = []
    let usable = true
    for (const [key, raw] of Object.entries(item.values) as [string, string | number][]) {
      if (known[key]) {
        const real = known[key].has(String(raw))
        if (!real && REQUIRED_ID[item.kind] === key) usable = false
        values[key] = real ? raw : ''
      } else if (typeof raw === 'number') {
        const [low, high] = RANGES[key] ?? [0, 1_000_000]
        values[key] = Math.min(high, Math.max(low, raw))
        if (raw !== 0 && !spoken.has(raw) && key !== 'needHour') doubtful.push({ key, heard: raw })
      } else values[key] = clean(raw)
    }
    if (!usable) continue

    const subject = SUBJECT[item.kind]
    const twin = base.fields.find((row) => row.kind === item.kind && (!subject || row.values[subject] === values[subject]))
    if (twin) {
      // Both found it. The deterministic numbers stay, and a disagreement becomes a question for the reviewer.
      for (const [key, value] of Object.entries(values)) {
        const held = twin.values[key]
        if (typeof value !== 'number' || typeof held !== 'number' || held === value || !spoken.has(value)) continue
        if (flags.some((row) => row.links.some((link) => link.fieldId === twin.id && link.key === key))) continue
        addFlag({
          kind: 'number', heard: '', start: 0, end: 0, suggestion: String(held), reason: `The rules read ${held} and the model read ${value}`, confidence: 0.5, confirm: true,
          options: [held, value].map((option) => ({ label: String(option), value: option })), links: [{ fieldId: twin.id, key }],
        })
      }
      continue
    }
    const added: DistilledField = { id: `m${fields.length + 1}`, kind: item.kind, confidence: Math.min(MODEL_CONFIDENCE, item.confidence, doubtful.length ? 0.4 : 1), values }
    fields.push(added)
    for (const { key } of doubtful) {
      addFlag({
        kind: 'number', heard: '', start: 0, end: 0, suggestion: String(values[key]), reason: `${values[key]} was not heard in the recording`, confidence: 0.3, confirm: true,
        options: [{ label: String(values[key]), value: values[key] }], links: [{ fieldId: added.id, key }],
      })
    }
  }

  for (const item of model.flags) {
    // A flag points at exact characters. If they are not in the transcript, there is nothing to point at.
    const start = item.heard ? transcript.indexOf(item.heard) : -1
    if (start < 0 || flags.some((row) => row.start === start && row.kind === item.kind)) continue
    addFlag({ ...item, suggestion: clean(item.suggestion), reason: clean(item.reason), start, end: start + item.heard.length, confirm: false, options: [], links: [] })
  }

  const limit = transcript.length * 3 + 200
  const pair = (text: string, fallback: string) => {
    const value = clean(text)
    return value && value.length <= limit && !invents(value, transcript) ? value : fallback
  }
  return {
    detectedLang: base.detectedLang,
    pairedEnglish: pair(model.pairedEnglish, base.pairedEnglish),
    pairedSpanish: pair(model.pairedSpanish, base.pairedSpanish),
    flags: flags.sort((a, b) => a.start - b.start),
    fields,
  }
}

export interface VoiceProposal extends DistillResult {
  engine: ModelTier
  degraded: boolean
}

export async function distillVoice(
  ports: { gateway: AiGateway; proposals: ProposalStore },
  input: { caller: Caller; userId: string; config: HarnessConfig; state: AppState; transcript: string; jobId: string; taskId: string; authorId: string },
): Promise<VoiceProposal> {
  const { caller, config, state, transcript } = input
  const base = inTimezone(caller.timezone, () => distill({ transcript, state, jobId: input.jobId, taskId: input.taskId, authorId: input.authorId }))
  const today = localDate(caller.timezone)
  const window = [addWorkdays(today, -3), addWorkdays(today, 7)]
  const near = state.tasks.filter((row) => row.id === input.taskId || (row.status !== 'done' && row.date >= window[0] && row.date <= window[1])).slice(0, 80)
  const { output, engine, degraded } = await ports.gateway.structured({
    caller,
    harnessId: config.id,
    want: config.routing.distill ?? config.routing.cleanup ?? config.routing.translate ?? 'fast',
    schemaName: 'voice_distill',
    schema: modelOutputSchema,
    prompt: {
      system: config.prompt.system,
      task: 'Task: read the transcript in the data. Give a clean English and a clean Spanish version of what was said, list the facts as fields, and flag words that may have been misheard. Copy "heard" exactly from the transcript.',
    },
    data: {
      today,
      transcript,
      currentTaskId: input.taskId,
      authorId: input.authorId,
      // Names and codes only. No phone numbers, pay, or cost leave the building.
      people: state.rateBook.employees.filter((row) => row.active).slice(0, 200).map((row) => ({ id: row.id, name: row.name })),
      equipment: state.equipment.filter((row) => row.status !== 'Retired').slice(0, 200).map((row) => ({ id: row.id, code: row.code, name: row.name })),
      tasks: near.map((row) => ({ id: row.id, title: row.title, titleEs: row.titleEs, date: row.date, hours: row.hours })),
    },
    maxOutputTokens: Math.max(1500, Math.min(4000, Math.ceil(transcript.length * 1.5))),
  })
  const result: VoiceProposal = { ...(output ? mergeModel(base, output, transcript, state) : base), engine, degraded }
  await ports.proposals.saveProposal({
    kind: 'voice', harnessId: config.id, harnessVersion: config.version, engine, degraded, requestedBy: input.userId, output: result,
    inputSha256: createHash('sha256').update(transcript).digest('hex'),
  })
  return result
}
