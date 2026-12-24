import { z } from 'zod'
import { sampleForecast, type Forecast, type HourPoint } from '../shared/lib/opt/weather'
import { requestJson, type Fetch } from './http'

const series = z.array(z.number().nullable()).max(400)
const responseSchema = z.object({
  hourly: z.object({
    time: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)).min(1).max(400),
    temperature_2m: series, relative_humidity_2m: series, dew_point_2m: series, precipitation: series, precipitation_probability: series, wind_speed_10m: series, wind_gusts_10m: series,
  }),
})

const TTL_MS = 30 * 60_000
const MAX_SITES = 500

export interface WeatherAdapter {
  /** Never fails. An unreachable provider gives a forecast marked `sample`. */
  forecast(lat: number, lon: number, today: string): Promise<Forecast>
}

/** Rounded to about a kilometer and cached, so a hundred phones on one job make one provider call. */
export function createOpenMeteo(options: { fetch: Fetch; baseUrl: string; apiKey?: string }): WeatherAdapter {
  const cache = new Map<string, { at: number; value: Promise<Forecast> }>()

  async function load(lat: number, lon: number): Promise<Forecast> {
    const query = new URLSearchParams({
      latitude: String(lat), longitude: String(lon),
      hourly: 'temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m',
      temperature_unit: 'fahrenheit', wind_speed_unit: 'mph', precipitation_unit: 'inch', timezone: 'auto', forecast_days: '7',
      ...(options.apiKey ? { apikey: options.apiKey } : {}),
    })
    const { hourly } = responseSchema.parse(await requestJson(options.fetch, 'open-meteo', `${options.baseUrl}/v1/forecast?${query}`, {}, 8_000))
    const hours: HourPoint[] = hourly.time.map((time, i) => ({
      date: time.slice(0, 10), hour: Number(time.slice(11, 13)),
      temp: hourly.temperature_2m[i] ?? 70, rh: hourly.relative_humidity_2m[i] ?? 30, dew: hourly.dew_point_2m[i] ?? 35,
      precip: hourly.precipitation[i] ?? 0, pop: hourly.precipitation_probability[i] ?? 0, wind: hourly.wind_speed_10m[i] ?? 5, gust: hourly.wind_gusts_10m[i] ?? 8,
    }))
    return { lat, lon, source: 'live', fetchedAt: new Date().toISOString(), hours }
  }

  return {
    async forecast(rawLat, rawLon, today) {
      const lat = Number(rawLat.toFixed(2))
      const lon = Number(rawLon.toFixed(2))
      const key = `${lat},${lon}`
      const held = cache.get(key)
      try {
        if (held && Date.now() - held.at < TTL_MS) return { ...(await held.value), source: 'cached' }
        const value = load(lat, lon)
        cache.delete(key)
        cache.set(key, { at: Date.now(), value })
        if (cache.size > MAX_SITES) cache.delete(cache.keys().next().value!)
        return await value
      } catch {
        cache.delete(key)
        return sampleForecast(lat, lon, today)
      }
    },
  }
}
