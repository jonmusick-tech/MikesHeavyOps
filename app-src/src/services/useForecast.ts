import { useCallback, useEffect, useState } from 'react'
import { todayIso } from '../lib/format'
import { sampleForecast, type Forecast } from '../lib/opt/weather'
import { adapters } from './adapters'

const FRESH_MS = 60 * 60 * 1000
const key = (lat: number, lon: number) => `heavyops:wx:${lat.toFixed(2)},${lon.toFixed(2)}`
const inflight = new Map<string, Promise<Forecast>>()
/** After a failure, wait before asking again on our own. A rate-limited or blocked service should not be hit on every screen change. */
const COOLDOWN_MS = 10 * 60 * 1000
const failedAt = new Map<string, number>()

function readCache(lat: number, lon: number): Forecast | null {
  try {
    const text = localStorage.getItem(key(lat, lon))
    const data = text ? (JSON.parse(text) as Forecast) : null
    // A forecast whose first day has passed would mislabel "today".
    return data?.hours.some((row) => row.date === todayIso()) ? { ...data, source: 'cached' } : null
  } catch {
    return null
  }
}

function load(lat: number, lon: number): Promise<Forecast> {
  const id = key(lat, lon)
  const running = inflight.get(id)
  if (running) return running
  const request = adapters.weather
    .fetchForecast(lat, lon, AbortSignal.timeout(9000))
    .then((forecast) => {
      failedAt.delete(id)
      try {
        localStorage.setItem(id, JSON.stringify(forecast))
      } catch {
        // Storage is full. The forecast still works for this session.
      }
      return forecast
    })
    .catch((error: unknown) => {
      failedAt.set(id, Date.now())
      throw error
    })
    .finally(() => inflight.delete(id))
  inflight.set(id, request)
  return request
}

export interface ForecastState {
  forecast: Forecast
  loading: boolean
  refresh: () => void
}

/** Always returns something to draw: live when reachable, then the last good copy, then a labeled sample. */
export function useForecast(lat: number, lon: number): ForecastState {
  const [forecast, setForecast] = useState<Forecast>(() => readCache(lat, lon) ?? sampleForecast(lat, lon, todayIso()))
  const [loading, setLoading] = useState(false)
  const [round, setRound] = useState(0)

  useEffect(() => {
    let live = true
    const cached = readCache(lat, lon)
    if (cached) setForecast(cached)
    else setForecast(sampleForecast(lat, lon, todayIso()))
    if (cached && round === 0 && Date.now() - Date.parse(cached.fetchedAt) < FRESH_MS) {
      setForecast({ ...cached, source: 'live' })
      return
    }
    if (!navigator.onLine) return
    if (round === 0 && Date.now() - (failedAt.get(key(lat, lon)) ?? 0) < COOLDOWN_MS) return
    setLoading(true)
    load(lat, lon)
      .then((next) => {
        if (live) setForecast(next)
      })
      .catch(() => undefined)
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [lat, lon, round])

  const refresh = useCallback(() => setRound((value) => value + 1), [])
  return { forecast, loading, refresh }
}
