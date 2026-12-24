/**
 * Service boundaries. Screens talk to these interfaces, never to a vendor.
 * The browser build uses the local implementations. `production.ts` holds clients for a hosted HeavyOps API.
 */
import type { Forecast } from '../../lib/opt/weather'
import type { AppState, Equipment, Job } from '../../types'
import type { Attachment, Briefing, CrewNotice, GeoStamp, Lang, ModelTier, Shift } from '../../typesOps'
import type { DistillInput, DistillResult } from '../../lib/voice/distill'

export type AdapterMode = 'live-client' | 'local-demo' | 'needs-backend'

export interface AdapterInfo {
  id: string
  label: string
  mode: AdapterMode
  /** Plain-language note shown on the architecture screen. */
  note: string
}

export interface SpeechHandlers {
  onInterim: (text: string) => void
  onFinal: (text: string, confidence: number) => void
  onError: (message: string) => void
  onEnd: () => void
}

export interface SpeechSession {
  stop: () => void
}

export interface SpeechAdapter extends AdapterInfo {
  isSupported: () => boolean
  start: (lang: Lang, handlers: SpeechHandlers) => SpeechSession
}

export interface IntelligenceAdapter extends AdapterInfo {
  distill: (input: DistillInput) => Promise<DistillResult & { engine: ModelTier; degraded: boolean }>
}

export interface WeatherAdapter extends AdapterInfo {
  fetchForecast: (lat: number, lon: number, signal?: AbortSignal) => Promise<Forecast>
}

export type UnitActivity = 'working' | 'idle' | 'off'

export interface UnitTelemetry {
  equipmentId: string
  code: string
  zone: string
  x: number
  y: number
  activity: UnitActivity
  engineHours: number
  idleHours: number
  availableHours: number
  idleGph: number
  lastPing: string
}

export interface GeofenceEvent {
  id: string
  equipmentId: string
  code: string
  zone: string
  kind: 'arrived' | 'departed'
  at: string
  lateMin: number
}

export interface FleetSnapshot {
  takenAt: string
  units: UnitTelemetry[]
  events: GeofenceEvent[]
}

export interface FleetGpsAdapter extends AdapterInfo {
  latest: (equipment: Equipment[], jobs: Job[], now: Date) => FleetSnapshot
  /** Fetch the first real snapshot, when there is a provider. */
  connect?: () => Promise<void>
}

export interface AuthTenantAdapter extends AdapterInfo {
  loadState: (tenantId: string) => Promise<AppState>
  saveState: (tenantId: string, state: AppState) => Promise<boolean>
}

export interface ShiftAdapter extends AdapterInfo {
  /** The hosted API re-checks consent, policy, and the open shift. It returns the shift it stored. */
  clockIn: (shift: Shift) => Promise<Shift>
  clockOut: (shift: Shift, at: string, geo: GeoStamp | null) => Promise<{ at: string; geo: GeoStamp | null }>
  breadcrumb: (shift: Shift, point: GeoStamp) => Promise<boolean>
}

export interface EvidenceAdapter extends AdapterInfo {
  /** Called after the file is hashed and kept on the device. Returns the record to save. */
  upload: (attachment: Attachment, file: Blob) => Promise<Attachment>
  /** Link to the stored original, or to a copy with metadata removed. Null means use the copy on this device. */
  link: (attachment: Attachment, variant: 'original' | 'client') => Promise<string | null>
}

export interface BriefingAdapter extends AdapterInfo {
  /** Receives the locally built brief and returns the one to file. */
  generate: (local: Briefing) => Promise<Briefing>
}

export interface DispatchNotifyAdapter extends AdapterInfo {
  /** Returns the notices with the channel that carried them. */
  send: (notices: CrewNotice[]) => Promise<CrewNotice[]>
  /** Link that opens the sender's own messaging app, when one can be built. */
  deepLink: (notice: CrewNotice, phone: string | undefined) => string | null
}

export interface ErpSyncAdapter extends AdapterInfo {
  /** Acknowledge queued changes up to a sequence number. */
  push: (tenantId: string, fromSeq: number, toSeq: number) => Promise<number>
}

export interface Adapters {
  speech: SpeechAdapter
  intelligence: IntelligenceAdapter
  weather: WeatherAdapter
  gps: FleetGpsAdapter
  tenants: AuthTenantAdapter
  notify: DispatchNotifyAdapter
  erp: ErpSyncAdapter
  shifts: ShiftAdapter
  evidence: EvidenceAdapter
  briefings: BriefingAdapter
}
