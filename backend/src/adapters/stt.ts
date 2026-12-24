import { z } from 'zod'
import { ProviderError, requestJson, type Fetch } from './http'

export interface SttRequest {
  audio: Uint8Array
  mime: string
  /** Server-made name with the right extension. The client's file name is never forwarded. */
  fileName: string
  lang: 'en' | 'es' | 'auto'
  keyterms: string[]
}

export interface SttResult {
  text: string
  words: { text: string; confidence: number | null; startMs: number; endMs: number }[]
  audioSeconds: number
}

export interface SttAdapter {
  readonly provider: string
  readonly model: string
  transcribe(request: SttRequest): Promise<SttResult>
}

const TIMEOUT_MS = 90_000
const seconds = z.number().min(0).max(86_400)
const text = z.string().max(200_000)
const ms = (value: number) => Math.round(value * 1000)
const unexpected = (provider: string) => new ProviderError(`${provider} sent an unexpected response shape`, { retryable: false, billed: 'unknown' })
const blob = (request: SttRequest) => new Blob([request.audio as Uint8Array<ArrayBuffer>], { type: request.mime })

export function createXaiStt(options: { fetch: Fetch; baseUrl: string; apiKey: string; model?: string }): SttAdapter {
  const model = options.model ?? 'grok-voice-transcribe-2.0'
  const schema = z.object({ text, duration: seconds, words: z.array(z.object({ text: z.string(), start: seconds, end: seconds })).max(100_000).optional() })
  return {
    provider: 'xai',
    model,
    async transcribe(request) {
      const form = new FormData()
      form.append('model', model)
      if (request.lang !== 'auto') form.append('language', request.lang)
      for (const term of request.keyterms.slice(0, 100)) form.append('keyterm', term.slice(0, 50))
      // xAI ignores any field that comes after the file.
      form.append('file', blob(request), request.fileName)
      const parsed = schema.safeParse(await requestJson(options.fetch, 'xai', `${options.baseUrl}/stt`, { method: 'POST', headers: { authorization: `Bearer ${options.apiKey}` }, body: form }, TIMEOUT_MS))
      if (!parsed.success) throw unexpected('xai')
      const { data } = parsed
      // xAI returns times but no per-word confidence. Null says so. A made-up number would hide it.
      return { text: data.text, audioSeconds: data.duration, words: (data.words ?? []).map((row) => ({ text: row.text, confidence: null, startMs: ms(row.start), endMs: ms(row.end) })) }
    },
  }
}

/** Any server that speaks OpenAI's /audio/transcriptions, including a self-hosted Whisper. */
export function createWhisperStt(options: { fetch: Fetch; baseUrl: string; apiKey?: string; model?: string }): SttAdapter {
  const model = options.model ?? 'whisper-1'
  const schema = z.object({ text, duration: z.coerce.number().min(0).max(86_400).default(0), words: z.array(z.object({ word: z.string(), start: seconds, end: seconds })).max(100_000).optional() })
  return {
    provider: 'whisper',
    model,
    async transcribe(request) {
      const form = new FormData()
      form.append('model', model)
      form.append('response_format', 'verbose_json')
      form.append('timestamp_granularities[]', 'word')
      if (request.lang !== 'auto') form.append('language', request.lang)
      if (request.keyterms.length) form.append('prompt', request.keyterms.join(', ').slice(0, 800))
      form.append('file', blob(request), request.fileName)
      const headers: Record<string, string> = options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}
      const parsed = schema.safeParse(await requestJson(options.fetch, 'whisper', `${options.baseUrl.replace(/\/+$/, '')}/audio/transcriptions`, { method: 'POST', headers, body: form }, TIMEOUT_MS))
      if (!parsed.success) throw unexpected('whisper')
      const { data } = parsed
      return { text: data.text, audioSeconds: data.duration, words: (data.words ?? []).map((row) => ({ text: row.word, confidence: null, startMs: ms(row.start), endMs: ms(row.end) })) }
    },
  }
}

export function createDeepgramStt(options: { fetch: Fetch; apiKey: string; model?: string; baseUrl?: string }): SttAdapter {
  const model = options.model ?? 'nova-3'
  const word = z.object({ word: z.string(), punctuated_word: z.string().optional(), start: seconds, end: seconds, confidence: z.number().min(0).max(1) })
  const schema = z.object({
    metadata: z.object({ duration: seconds }),
    results: z.object({ channels: z.array(z.object({ alternatives: z.array(z.object({ transcript: text, words: z.array(word).max(100_000).default([]) })).min(1) })).min(1) }),
  })
  return {
    provider: 'deepgram',
    model,
    async transcribe(request) {
      const query = new URLSearchParams({ model, language: request.lang === 'auto' ? 'multi' : request.lang, smart_format: 'false', punctuate: 'true' })
      for (const term of request.keyterms.slice(0, 100)) query.append('keyterm', term.slice(0, 50))
      const init = { method: 'POST', headers: { authorization: `Token ${options.apiKey}`, 'content-type': request.mime }, body: blob(request) }
      const parsed = schema.safeParse(await requestJson(options.fetch, 'deepgram', `${options.baseUrl ?? 'https://api.deepgram.com'}/v1/listen?${query}`, init, TIMEOUT_MS))
      if (!parsed.success) throw unexpected('deepgram')
      const [best] = parsed.data.results.channels[0].alternatives
      return {
        text: best.transcript,
        audioSeconds: parsed.data.metadata.duration,
        words: best.words.map((row) => ({ text: row.punctuated_word ?? row.word, confidence: row.confidence, startMs: ms(row.start), endMs: ms(row.end) })),
      }
    },
  }
}
