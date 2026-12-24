import type { AppState } from '../../types'
import type { GeoStamp, VoiceRecord } from '../../typesOps'
import { voiceId } from '../audit'
import { distill, type DistillResult } from './distill'

export interface CaptureInput {
  state: AppState
  transcript: string
  jobId: string
  taskId: string
  authorId: string
  authorName: string
  authorRole: string
  noiseScore: number
  engine: string
  audioSeconds?: number
  attachmentIds?: string[]
  geo?: GeoStamp | null
  timestampIso: string
  pair?: { en: string; es: string }
}

/** Uses the given reading of the note when a service produced one, and the local rules otherwise. */
export function buildVoiceRecord(input: CaptureInput, reading?: DistillResult & { cloud?: boolean }): VoiceRecord {
  const result = reading ?? distill(input)
  // The scripted demos ship with real translations, so the diary entry can use clean English.
  const fields = input.pair ? result.fields.map((field) => (field.kind === 'diary' ? { ...field, values: { ...field.values, note: input.pair!.en } } : field)) : result.fields
  return {
    id: voiceId(),
    rawTranscript: input.transcript,
    detectedLang: result.detectedLang,
    pairedEnglish: input.pair?.en ?? result.pairedEnglish,
    pairedSpanish: input.pair?.es ?? result.pairedSpanish,
    pairedSource: input.pair ? 'demo-script' : reading?.cloud ? 'cloud' : 'glossary',
    timestampIso: input.timestampIso,
    authorId: input.authorId,
    authorName: input.authorName,
    authorRole: input.authorRole,
    jobId: input.jobId,
    taskId: input.taskId,
    noiseScore: input.noiseScore,
    engine: input.engine,
    audioSeconds: input.audioSeconds ?? 0,
    attachmentIds: input.attachmentIds ?? [],
    geo: input.geo ?? null,
    flags: result.flags,
    distilledFields: fields,
    resolutions: [],
    decisions: [],
  }
}
