import { localIso } from '../../lib/format'
import type { Forecast, HourPoint } from '../../lib/opt/weather'
import { loadTenant, saveTenant } from '../../lib/platform'
import { distill } from '../../lib/voice/distill'
import type { AuthTenantAdapter, BriefingAdapter, DispatchNotifyAdapter, ErpSyncAdapter, EvidenceAdapter, FleetGpsAdapter, GeofenceEvent, IntelligenceAdapter, ShiftAdapter, UnitTelemetry, WeatherAdapter } from './types'

export const localIntelligence: IntelligenceAdapter = {
  id: 'local-rules',
  label: 'Local bilingual rules',
  mode: 'local-demo',
  note: 'Deterministic pattern matching in the browser. Same input, same output, no cost per note. It misses phrasing the rules do not cover.',
  distill: async (input) => ({ ...distill(input), engine: 'rules', degraded: false }),
}

interface OpenMeteoResponse {
  hourly?: Record<string, (number | null)[]> & { time: string[] }
}

export const openMeteo: WeatherAdapter = {
  id: 'open-meteo',
  label: 'Open-Meteo forecast',
  mode: 'live-client',
  note: 'Live 7-day hourly forecast, no key. The free tier is for non-commercial use, so paying clients need the commercial plan.',
  async fetchForecast(lat, lon, signal) {
    const query = new URLSearchParams({
      latitude: lat.toFixed(4),
      longitude: lon.toFixed(4),
      hourly: 'temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m',
      temperature_unit: 'fahrenheit',
      wind_speed_unit: 'mph',
      precipitation_unit: 'inch',
      timezone: 'auto',
      forecast_days: '7',
    })
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${query}`, { signal })
    if (!response.ok) throw new Error(`Open-Meteo returned ${response.status}`)
    const data = (await response.json()) as OpenMeteoResponse
    const hourly = data.hourly
    if (!hourly?.time?.length) throw new Error('Open-Meteo returned no hourly data')
    const at = (key: string, i: number, fallback: number) => hourly[key]?.[i] ?? fallback
    const hours: HourPoint[] = hourly.time.map((time, i) => ({
      date: time.slice(0, 10),
      hour: Number(time.slice(11, 13)),
      temp: at('temperature_2m', i, 70),
      rh: at('relative_humidity_2m', i, 30),
      dew: at('dew_point_2m', i, 35),
      precip: at('precipitation', i, 0),
      pop: at('precipitation_probability', i, 0),
      wind: at('wind_speed_10m', i, 5),
      gust: at('wind_gusts_10m', i, 8),
    }))
    const forecast: Forecast = { lat, lon, source: 'live', fetchedAt: new Date().toISOString(), hours }
    return forecast
  },
}

function seeded(text: string): () => number {
  let h = 2166136261
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507)
    h = Math.imul(h ^ (h >>> 13), 3266489909)
    h ^= h >>> 16
    return (h >>> 0) / 4294967296
  }
}

const IDLE_GPH: [RegExp, number][] = [
  [/mini/i, 0.4],
  [/excavator|crane/i, 1.7],
  [/dozer|paver|grader/i, 1.5],
  [/loader/i, 1.2],
  [/truck/i, 0.9],
]

/** Map positions for the yard and up to four jobs on the schematic, in a 1000 by 420 box. */
export const ZONES = [
  { x: 120, y: 318 },
  { x: 360, y: 120 },
  { x: 720, y: 290 },
  { x: 860, y: 96 },
  { x: 520, y: 330 },
]

export const simulatedGps: FleetGpsAdapter = {
  id: 'sim-gps',
  label: 'Simulated telematics',
  mode: 'local-demo',
  note: 'Generated from each unit number and the date. No real machine is being tracked.',
  latest(equipment, jobs, now) {
    const today = localIso(now)
    const units: UnitTelemetry[] = []
    const events: GeofenceEvent[] = []
    for (const unit of equipment.filter((row) => row.status !== 'Retired')) {
      const next = seeded(`${unit.code}|${today}`)
      for (let i = 0; i < 3; i += 1) next()
      const slot = jobs.findIndex((job) => job.id === unit.assignedJobId) + 1
      const zone = ZONES[Math.min(slot, ZONES.length - 1)]
      const down = unit.status === 'Down'
      const engineHours = down ? 0 : slot === 0 ? 4 + next() * 8 : 26 + next() * 24
      const idleShare = 0.14 + next() * 0.38
      const roll = next()
      units.push({
        equipmentId: unit.id,
        code: unit.code,
        zone: slot === 0 ? 'Yard' : (jobs[slot - 1]?.number ?? 'Job'),
        x: zone.x + (next() - 0.5) * 150,
        y: zone.y + (next() - 0.5) * 84,
        activity: down || slot === 0 ? 'off' : roll > idleShare ? 'working' : 'idle',
        engineHours,
        idleHours: engineHours * idleShare,
        availableHours: 50,
        idleGph: IDLE_GPH.find(([re]) => re.test(unit.klass))?.[1] ?? 1,
        lastPing: new Date(now.getTime() - Math.round(next() * 9) * 60_000).toISOString(),
      })
      if (!down && slot > 0) {
        const late = Math.round(next() * 46) - 14
        events.push({ id: `ge-${unit.id}`, equipmentId: unit.id, code: unit.code, zone: jobs[slot - 1]?.number ?? 'Job', kind: 'arrived', at: new Date(new Date(`${today}T06:00:00`).getTime() + late * 60_000).toISOString(), lateMin: Math.max(0, late) })
      }
    }
    return { takenAt: now.toISOString(), units, events: events.sort((a, b) => b.lateMin - a.lateMin) }
  },
}

export const localTenants: AuthTenantAdapter = {
  id: 'local-tenants',
  label: 'Browser storage',
  mode: 'local-demo',
  note: 'Each client has its own storage prefix on this device. That separates data for a demo. It is not a security boundary.',
  loadState: async (tenantId) => loadTenant(tenantId),
  saveState: async (tenantId, state) => saveTenant(tenantId, state),
}

export const localNotify: DispatchNotifyAdapter = {
  id: 'sms-link',
  label: 'Text-message links',
  mode: 'live-client',
  note: 'Writes each sheet in the worker’s language and opens it in your own messaging app. Automatic sending needs an SMS provider.',
  send: async (notices) => notices,
  deepLink: (notice, phone) => (phone ? `sms:+1${phone.replace(/\D/g, '')}?&body=${encodeURIComponent(notice.body)}` : null),
}

export const localErp: ErpSyncAdapter = {
  id: 'loopback',
  label: 'Local loopback',
  mode: 'local-demo',
  note: 'Queues changes while offline and acknowledges them when the connection returns. Nothing leaves this browser. CSV exports are real.',
  push: (_tenantId, _fromSeq, toSeq) => new Promise((resolve) => setTimeout(() => resolve(toSeq), 700)),
}

export const localShifts: ShiftAdapter = {
  id: 'local-shifts',
  label: 'Clock-in on this device',
  mode: 'local-demo',
  note: 'Real device location, only between clock-in and clock-out. Kept in this browser.',
  clockIn: async (shift) => shift,
  clockOut: async (_shift, at, geo) => ({ at, geo }),
  breadcrumb: async () => true,
}

export const localEvidence: EvidenceAdapter = {
  id: 'indexeddb',
  label: 'Photo and video storage on this device',
  mode: 'local-demo',
  note: 'Files are hashed with SHA-256 and kept in this browser. Clearing site data deletes them.',
  upload: async (attachment) => attachment,
  link: async () => null,
}

export const localBriefings: BriefingAdapter = {
  id: 'local-briefings',
  label: 'Local briefings',
  mode: 'local-demo',
  note: 'Written by rules when you open them. Nothing is sent on a schedule from a browser.',
  generate: async (local) => local,
}
