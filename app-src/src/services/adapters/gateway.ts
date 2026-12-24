/**
 * Browser client for the HeavyOps API. Written against backend/CONTRACT.md.
 *
 * Loaded only when VITE_API_BASE_URL is set. No vendor key ever reaches this bundle. The access token lives in memory,
 * the refresh token is an HttpOnly cookie, and the tenant and role come from the server.
 */
import { uid } from '../../lib/format'
import type { Forecast } from '../../lib/opt/weather'
import { readBlob } from '../../lib/evidence'
import type { DistillResult } from '../../lib/voice/distill'
import type { UserRole } from '../../types'
import type { Briefing, GeoStamp, HarnessConfig, HarnessVersion, ModelTier, Shift, SpendCaps, UsageKind } from '../../typesOps'
import type { Adapters, FleetSnapshot } from './types'

export interface SessionUser {
  id: string
  name: string
  role: UserRole
  tenantId: string
  tenantName: string
  employeeId: string
}

export interface RecordChange {
  collection: string
  id: string
  op: 'upsert' | 'delete'
  value?: unknown
}

export interface WorkspaceRecord {
  collection: string
  id: string
  value: unknown
  version: number
  deleted: boolean
}

export interface ChangeResult {
  version: number
  applied: number
  rejected: { collection: string; id: string; code: string; message: string }[]
}

export interface UsageSummary {
  month: string
  totalUsd: number
  todayUsd: number
  caps: SpendCaps
  level: string
  byKind: { kind: UsageKind; provider: string; model: string; calls: number; costUsd: number }[]
}

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export class Gateway {
  private base: string
  private token = ''
  private refreshing: Promise<SessionUser | null> | null = null
  /** Called when the session cannot be renewed. */
  onSignedOut: () => void = () => undefined

  constructor(baseUrl: string) {
    this.base = baseUrl.replace(/\/+$/, '')
  }

  private async send(method: string, path: string, body?: FormData | object, key?: string): Promise<Response> {
    const form = body instanceof FormData
    return fetch(`${this.base}/v1${path}`, {
      method,
      credentials: 'include',
      headers: {
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: form ? body : body ? JSON.stringify(body) : undefined,
    })
  }

  async call<T>(method: 'GET' | 'POST' | 'PUT', path: string, body?: FormData | object): Promise<T> {
    // One key covers the retry after a token refresh, so the server never applies a write twice.
    const key = method === 'GET' ? undefined : uid('idem') + Date.now().toString(36)
    let response = await this.send(method, path, body, key)
    if (response.status === 401 && !path.startsWith('/auth/')) {
      if (!(await this.refresh())) {
        this.onSignedOut()
        throw new ApiError(401, 'signed_out', 'Your session ended. Sign in again.')
      }
      response = await this.send(method, path, body, key)
    }
    if (!response.ok) {
      const detail = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null
      throw new ApiError(response.status, detail?.error?.code ?? 'http_error', detail?.error?.message ?? `The server answered ${response.status}.`)
    }
    return (response.status === 204 ? undefined : await response.json()) as T
  }

  private keep(session: { accessToken: string; user: SessionUser }): SessionUser {
    this.token = session.accessToken
    return session.user
  }

  async login(tenant: string, email: string, password: string): Promise<SessionUser> {
    return this.keep(await this.call('POST', '/auth/login', { tenant, email, password }))
  }

  /** A reused refresh token ends the session, so requests share one refresh and browser tabs take turns. */
  refresh(): Promise<SessionUser | null> {
    const renew = () => this.call<{ accessToken: string; user: SessionUser }>('POST', '/auth/refresh', {})
    this.refreshing ??= (navigator.locks ? navigator.locks.request('heavyops-refresh', renew) : renew())
      .then((session) => this.keep(session))
      .catch(() => null)
      .finally(() => {
        this.refreshing = null
      })
    return this.refreshing
  }

  async logout(): Promise<void> {
    await this.call('POST', '/auth/logout', {}).catch(() => undefined)
    this.token = ''
    this.onSignedOut()
  }

  workspace = (since = 0) => this.call<{ version: number; full: boolean; records: WorkspaceRecord[]; masked: string[] }>('GET', `/workspace?since=${since}`)
  changes = (changes: RecordChange[]) => this.call<ChangeResult>('POST', '/workspace/changes', { changes })
  harnesses = () => this.call<{ harnesses: HarnessConfig[] }>('GET', '/harnesses')
  saveHarness = (config: HarnessConfig, note: string) => this.call<HarnessVersion>('PUT', `/harnesses/${config.id}`, { config, note })
  saveCaps = (caps: SpendCaps) => this.call<SpendCaps>('PUT', '/usage/caps', caps)
  usage = () => this.call<UsageSummary>('GET', `/usage/summary?month=${new Date().toISOString().slice(0, 7)}`)
  briefings = () => this.call<{ briefings: Briefing[] }>('GET', '/briefings?limit=20')
  myShifts = () => this.call<{ current: Shift | null; recent: Shift[] }>('GET', '/shifts/me')
}

interface Transcript {
  text: string
  language: string
  words: { text: string; confidence: number | null }[]
  audioSeconds: number
  /** Set when the server could not transcribe. The text is then empty and the worker types the note. */
  reason?: 'not_configured' | 'spend_cap' | 'provider'
}

const NO_TRANSCRIPT = {
  not_configured: 'Voice transcription is not set up on this server yet. Type the note below.',
  spend_cap: 'The voice budget for today is used up. Type the note below and it will still be sorted.',
  provider: 'The transcription service is not answering. Type the note below.',
}

/** The same adapter set the demo uses, answered by the server. GPS stays simulated until a telematics provider is connected. */
export function gatewayAdapters(gateway: Gateway, local: Adapters): Adapters {
  const info = { mode: 'needs-backend' as const }
  let snapshot: FleetSnapshot | null = null
  return {
    ...local,
    speech: {
      ...info,
      id: 'api-speech',
      label: 'HeavyOps speech service',
      note: 'Audio goes to your own backend, which calls the speech provider with your crew names and unit numbers as hints.',
      isSupported: () => typeof MediaRecorder !== 'undefined' && Boolean(navigator.mediaDevices),
      start(lang, handlers) {
        let recorder: MediaRecorder | null = null
        let stopped = false
        const chunks: Blob[] = []
        void navigator.mediaDevices
          .getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true } })
          .then((stream) => {
            const type = ['audio/webm', 'audio/mp4'].find((row) => MediaRecorder.isTypeSupported(row)) ?? ''
            recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined)
            recorder.ondataavailable = (event) => chunks.push(event.data)
            recorder.onstop = () => {
              stream.getTracks().forEach((track) => track.stop())
              handlers.onInterim('Transcribing…')
              const form = new FormData()
              form.append('lang', lang)
              form.append('audio', new Blob(chunks, { type: type || 'audio/webm' }), type === 'audio/mp4' ? 'note.m4a' : 'note.webm')
              gateway
                .call<Transcript>('POST', '/speech/transcribe', form)
                .then((result) => {
                  const scores = result.words.flatMap((row) => (row.confidence === null ? [] : [row.confidence]))
                  if (result.reason) handlers.onError(NO_TRANSCRIPT[result.reason])
                  else if (result.text.trim()) handlers.onFinal(result.text, scores.length ? scores.reduce((sum, row) => sum + row, 0) / scores.length : 0.85)
                  else handlers.onError('No words were heard. Move closer to the phone and try again.')
                })
                .catch((error: unknown) => handlers.onError(error instanceof Error ? error.message : 'Transcription failed. Type the note below.'))
                .finally(handlers.onEnd)
            }
            recorder.start(1000)
            if (stopped) recorder.stop()
          })
          .catch(() => {
            handlers.onError('Microphone access is blocked. Allow it in the browser, or type the note below.')
            handlers.onEnd()
          })
        return {
          stop: () => {
            stopped = true
            if (recorder?.state === 'recording') recorder.stop()
          },
        }
      },
    },
    intelligence: {
      ...info,
      id: 'api-distill',
      label: 'HeavyOps note reader',
      note: 'Server-side model with the local rules as a check. Falls back to rules at the spend cap.',
      distill: (input) => gateway.call<DistillResult & { engine: ModelTier; degraded: boolean }>('POST', '/voice/distill', { transcript: input.transcript, jobId: input.jobId, taskId: input.taskId, authorId: input.authorId }),
    },
    weather: {
      ...info,
      id: 'api-weather',
      label: 'HeavyOps weather cache',
      note: 'One cached forecast per jobsite, shared by everyone.',
      fetchForecast: (lat, lon) => gateway.call<Forecast>('GET', `/weather?lat=${lat}&lon=${lon}`),
    },
    gps: {
      ...local.gps,
      latest: (equipment, jobs, now) => snapshot ?? local.gps.latest(equipment, jobs, now),
      connect: () =>
        gateway
          .call<FleetSnapshot>('GET', '/fleet/latest')
          .then((data) => {
            snapshot = data
          })
          .catch(() => undefined),
    },
    notify: {
      ...info,
      id: 'api-sms',
      label: 'HeavyOps text messages',
      note: 'Sent by the server with a receipt for each worker. The text-it link stays as a backup.',
      send: async (notices) => {
        await gateway.call('POST', '/dispatch/send', { notices: notices.map(({ id, employeeId, body }) => ({ id, employeeId, body })) })
        return notices
      },
      deepLink: local.notify.deepLink,
    },
    erp: { ...info, id: 'api-sync', label: 'HeavyOps record sync', note: 'Every change is saved per record on the server. Accounting export needs an ERP connection.', push: async (_tenantId, _from, to) => to },
    shifts: {
      ...info,
      id: 'api-shifts',
      label: 'HeavyOps time clock',
      note: 'The server refuses any location outside an open shift.',
      clockIn: (shift) => gateway.call<Shift>('POST', '/shifts/clock-in', { jobId: shift.jobId, consent: true, ...(shift.inGeo ? { geo: shift.inGeo } : {}) }),
      clockOut: async (_shift, _at, geo) => {
        const done = await gateway.call<Shift>('POST', '/shifts/clock-out', geo ? { geo } : {})
        return { at: done.clockOut, geo: done.outGeo }
      },
      breadcrumb: (_shift, point: GeoStamp) =>
        gateway
          .call<{ accepted: number }>('POST', '/shifts/breadcrumbs', { points: [point] })
          .then((result) => result.accepted > 0)
          .catch(() => false),
    },
    evidence: {
      ...info,
      id: 'api-evidence',
      label: 'HeavyOps evidence store',
      note: 'Direct upload to private storage with a signed link. The hash is checked on arrival.',
      async upload(attachment, file) {
        if (!attachment.sha256) throw new Error('this browser cannot hash files')
        const ask = (geo: GeoStamp | null) =>
          gateway.call<{ evidenceId: string; upload: { url: string; headers: Record<string, string> } }>('POST', '/evidence/presign', {
            name: attachment.name, mime: attachment.mime, bytes: attachment.bytes, sha256: attachment.sha256, links: attachment.links, capturedAt: attachment.capturedAt, ...(geo ? { geo } : {}),
          })
        let geo = attachment.geo
        const slot = await ask(geo).catch((error: unknown) => {
          // The server is stricter about location than the phone. Losing the pin is fine, losing the photo is not.
          if (!geo || !(error instanceof ApiError) || (error.code !== 'not_clocked_in' && error.code !== 'location_policy')) throw error
          geo = null
          return ask(null)
        })
        const put = await fetch(slot.upload.url, { method: 'PUT', headers: slot.upload.headers, body: file })
        if (!put.ok) throw new Error(`storage answered ${put.status}`)
        const done = await gateway.call<{ status: string; reason?: string }>('POST', `/evidence/${slot.evidenceId}/complete`, {})
        if (done.status === 'rejected') throw new Error(done.reason ?? 'the file was rejected')
        return { ...attachment, id: slot.evidenceId, geo, storage: 'remote' }
      },
      async link(attachment, variant) {
        if (attachment.storage !== 'remote' && (await readBlob(attachment.id))) return null
        const { url } = await gateway.call<{ url: string }>('GET', `/evidence/${attachment.id}/url${variant === 'client' ? '?variant=client' : ''}`)
        return url
      },
    },
    briefings: {
      ...info,
      id: 'api-briefings',
      label: 'HeavyOps briefings',
      note: 'Written on schedule in the client’s time zone.',
      generate: (live) => gateway.call<Briefing>('POST', '/briefings/generate', { harnessId: live.harnessId, cadence: live.cadence }),
    },
  }
}
