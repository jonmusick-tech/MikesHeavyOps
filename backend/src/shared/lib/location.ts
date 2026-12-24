// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState } from '../types'
import type { GeoStamp, LocationMode, LocationPolicy, Shift } from '../typesOps'

export const LOCATION_MODES: { id: LocationMode; label: string; detail: string }[] = [
  { id: 'geofence-ping', label: 'Clock-in and clock-out only', detail: 'One reading when a shift starts and one when it ends. Best for battery, trust, and adoption.' },
  { id: 'active-breadcrumbs', label: 'On-shift breadcrumbs', detail: 'A reading every few minutes while clocked in. Stops at clock-out. Tell your crew first, and check state law.' },
  { id: 'fleet-only', label: 'Machines only', detail: 'Telematics on equipment. No person’s location is ever recorded, including on photos and flags.' },
]

export function defaultLocationPolicy(): LocationPolicy {
  return { mode: 'geofence-ping', geofenceRadiusM: 250, breadcrumbMinutes: 10, retentionDays: 90 }
}

export function openShift(shifts: Shift[], employeeId: string): Shift | undefined {
  return shifts.find((row) => row.employeeId === employeeId && !row.clockOut)
}

export type GeoRule = { ok: true; shift: Shift } | { ok: false; reason: 'fleet-only' | 'off-shift' }

/** The one rule for people: no open shift, no location. */
export function geoRule(state: Pick<AppState, 'shifts' | 'locationPolicy'>, employeeId: string): GeoRule {
  if (state.locationPolicy.mode === 'fleet-only') return { ok: false, reason: 'fleet-only' }
  const shift = openShift(state.shifts, employeeId)
  return shift ? { ok: true, shift } : { ok: false, reason: 'off-shift' }
}

export function metersBetween(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180
  const dLat = (b.latitude - a.latitude) * rad
  const dLon = (b.longitude - a.longitude) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2
  return 6_371_000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function insideSite(geo: GeoStamp | null, site: { lat: number; lon: number } | undefined, radiusM: number): boolean | null {
  if (!geo || !site) return null
  return metersBetween(geo, { latitude: site.lat, longitude: site.lon }) <= radiusM + geo.accuracyM
}

/** One reading from the device, or null when it is refused, slow, or unavailable. Never throws and never watches. */
export function readDevice(timeoutMs = 6000): Promise<GeoStamp | null> {
  return new Promise((resolve) => {
    if (!navigator.geolocation) {
      resolve(null)
      return
    }
    const timer = window.setTimeout(() => resolve(null), timeoutMs + 500)
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        window.clearTimeout(timer)
        resolve({ latitude: Number(coords.latitude.toFixed(6)), longitude: Number(coords.longitude.toFixed(6)), accuracyM: Math.round(coords.accuracy), capturedAt: new Date(timestamp).toISOString(), source: 'device' })
      },
      () => {
        window.clearTimeout(timer)
        resolve(null)
      },
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 30_000 },
    )
  })
}

export function samplePoint(site: { lat: number; lon: number }): GeoStamp {
  return { latitude: Number((site.lat + 0.0006).toFixed(6)), longitude: Number((site.lon - 0.0004).toFixed(6)), accuracyM: 9, capturedAt: new Date().toISOString(), source: 'sample' }
}

export function geoLabel(geo: GeoStamp | null): string {
  if (!geo) return 'No location'
  return `${geo.latitude.toFixed(5)}, ${geo.longitude.toFixed(5)} ±${geo.accuracyM} m${geo.source === 'sample' ? ' (sample)' : ''}`
}
