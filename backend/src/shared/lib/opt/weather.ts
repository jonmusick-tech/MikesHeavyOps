// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { PourInputs } from '../../typesOps'
import { addDays, clock, diffDays, isSunday, shortDate } from '../format'

export interface HourPoint {
  date: string
  hour: number
  temp: number
  rh: number
  dew: number
  precip: number
  pop: number
  wind: number
  gust: number
}

export interface Forecast {
  lat: number
  lon: number
  source: 'live' | 'cached' | 'sample'
  fetchedAt: string
  hours: HourPoint[]
}

export type Level = 'good' | 'watch' | 'stop'

export interface DayCheck {
  id: 'concrete' | 'asphalt' | 'trench' | 'coating' | 'heat' | 'wind'
  label: string
  level: Level
  reason: string
}

export interface DaySummary {
  date: string
  high: number
  low: number
  rain: number
  pop: number
  wind: number
  rhLow: number
  peakEvap: number
  peakHeatIndex: number
  checks: DayCheck[]
  level: Level
}

/**
 * Surface evaporation in lb/ft²/hr, the equation behind the ACI 305 nomograph (Uno, 1998).
 * Concrete and air temperature in °F, wind in mph.
 */
export function evaporationRate(concreteF: number, airF: number, rh: number, windMph: number): number {
  const r = Math.min(100, Math.max(0, rh)) / 100
  return Math.max(0, (Math.max(0, concreteF) ** 2.5 - r * Math.max(0, airF) ** 2.5) * (1 + 0.4 * windMph) * 1e-6)
}

/** NWS heat index (Rothfusz regression with the low-humidity adjustment). Below 80°F it equals air temperature. */
export function heatIndex(t: number, rh: number): number {
  if (t < 80) return t
  let hi =
    -42.379 + 2.04901523 * t + 10.14333127 * rh - 0.22475541 * t * rh - 0.00683783 * t * t - 0.05481717 * rh * rh + 0.00122874 * t * t * rh + 0.00085282 * t * rh * rh - 0.00000199 * t * t * rh * rh
  if (rh < 13 && t <= 112) hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17)
  return Math.max(hi, t - 6)
}

/** Initial set in hours. Roughly 5.5 hrs at 70°F, a third longer for every 10°F cooler. */
export function setTimeHours(avgF: number): number {
  return 5.5 * 1.33 ** ((70 - avgF) / 10)
}

/** Nurse-Saul equivalent age at 73°F with a 14°F datum: calendar days until concrete behaves like it is 7 days old. */
export function daysToSevenDayStrength(hours: HourPoint[]): number {
  const need = 7 * 24
  let age = 0
  for (let i = 0; i < hours.length; i += 1) {
    age += Math.max(0, hours[i].temp - 14) / (73 - 14)
    if (age >= need) return (i + 1) / 24
  }
  const perHour = hours.length ? age / hours.length : 1
  return perHour > 0 ? need / perHour / 24 : Infinity
}

const worst = (levels: Level[]): Level => (levels.includes('stop') ? 'stop' : levels.includes('watch') ? 'watch' : 'good')

export function summarizeDays(forecast: Forecast, concreteF = 75): DaySummary[] {
  const byDate = new Map<string, HourPoint[]>()
  for (const point of forecast.hours) byDate.set(point.date, [...(byDate.get(point.date) ?? []), point])
  return [...byDate.entries()].map(([date, hours]) => {
    const work = hours.filter((row) => row.hour >= 6 && row.hour <= 16)
    const shift = work.length ? work : hours
    const high = Math.max(...hours.map((row) => row.temp))
    const low = Math.min(...hours.map((row) => row.temp))
    const rain = hours.reduce((sum, row) => sum + row.precip, 0)
    const pop = Math.max(...shift.map((row) => row.pop))
    const wind = Math.max(...shift.map((row) => row.wind))
    const gust = Math.max(...shift.map((row) => row.gust))
    const rhLow = Math.min(...shift.map((row) => row.rh))
    const evap = shift.map((row) => evaporationRate(concreteF, row.temp, row.rh, row.wind))
    const peakEvap = Math.max(...evap)
    const peakHeatIndex = Math.max(...shift.map((row) => heatIndex(row.temp, row.rh)))
    const paving = shift.filter((row) => row.temp >= 50 && row.precip < 0.01 && row.wind < 25)
    const coating = shift.filter((row) => row.temp - row.dew >= 5 && row.rh < 85 && row.temp >= 50)
    const warmest = Math.max(...shift.map((row) => row.temp))

    const checks: DayCheck[] = [
      {
        id: 'concrete',
        label: 'Concrete',
        level: rain >= 0.1 || peakEvap > 0.25 || low < 25 ? 'stop' : peakEvap > 0.15 || low < 40 || warmest > 90 ? 'watch' : 'good',
        reason:
          rain >= 0.1
            ? `${rain.toFixed(2)} in. of rain on fresh concrete`
            : peakEvap > 0.15
              ? `Evaporation peaks at ${peakEvap.toFixed(2)} lb/ft²/hr (limit 0.20)`
              : low < 40
                ? `Low of ${low.toFixed(0)}°F: blankets or heat (ACI 306)`
                : warmest > 90
                  ? `${warmest.toFixed(0)}°F: cool the mix, fog, and cure early`
                  : 'Inside placing and curing limits',
      },
      {
        id: 'asphalt',
        label: 'Asphalt',
        level: paving.length >= 6 ? 'good' : paving.length >= 3 ? 'watch' : 'stop',
        reason: paving.length ? `${paving.length} dry hours at 50°F or warmer, from ${clock(paving[0].hour)}` : 'No dry hours at 50°F or warmer',
      },
      {
        id: 'trench',
        label: 'Trench',
        level: rain >= 0.5 ? 'stop' : rain >= 0.1 || pop >= 50 ? 'watch' : 'good',
        reason: rain >= 0.5 ? `${rain.toFixed(2)} in.: dewater and re-classify soil before entry` : rain >= 0.1 || pop >= 50 ? 'Competent person re-inspects after rain (29 CFR 1926.651(k))' : 'Dry walls, normal daily inspection',
      },
      {
        id: 'coating',
        label: 'Coatings',
        level: coating.length >= 6 ? 'good' : coating.length >= 3 ? 'watch' : 'stop',
        reason: coating.length ? `${coating.length} hours at least 5°F above dew point and under 85% RH` : 'Surface stays too close to dew point',
      },
      {
        id: 'heat',
        label: 'Crew heat',
        level: peakHeatIndex >= 103 ? 'stop' : peakHeatIndex >= 80 ? 'watch' : 'good',
        reason: peakHeatIndex >= 90 ? `Heat index ${peakHeatIndex.toFixed(0)}°F: 15-min shaded rest every 2 hrs` : peakHeatIndex >= 80 ? `Heat index ${peakHeatIndex.toFixed(0)}°F: water, shade, acclimatize new hires` : 'No heat trigger',
      },
      {
        id: 'wind',
        label: 'Wind / picks',
        level: gust >= 35 || wind >= 30 ? 'stop' : gust >= 25 || wind >= 20 ? 'watch' : 'good',
        reason: gust >= 25 || wind >= 20 ? `Gusts to ${gust.toFixed(0)} mph: check crane chart and dust control` : `Gusts under ${Math.max(25, Math.ceil(gust))} mph`,
      },
    ]
    return { date, high, low, rain, pop, wind, rhLow, peakEvap, peakHeatIndex, checks, level: worst(checks.map((row) => row.level)) }
  })
}

export interface PourWindow {
  date: string
  hour: number
  peakEvap: number
  minNext24: number
  maxTemp: number
  rainChance: number
  setHours: number
  riskPct: number
  reworkCost: number
  setDragCost: number
  shiftCost: number
  total: number
  drivers: string[]
}

export interface PourResult {
  planned: PourWindow | null
  best: PourWindow | null
  savings: number
  hoursMoved: number
  strengthDays: number
}

const PLACE_RATE_CY_HR = 40
/** Tear-out, disposal, and re-placement compared with placing it once. */
const REWORK_FACTOR = 2.4

export function evaluatePour(forecast: Forecast, input: PourInputs, date: string, hour: number): PourWindow | null {
  const start = forecast.hours.findIndex((row) => row.date === date && row.hour === Math.floor(hour))
  if (start < 0) return null
  const placing = Math.max(1, Math.ceil(input.volumeCy / PLACE_RATE_CY_HR))
  const open = forecast.hours.slice(start, start + placing + 4)
  const early = forecast.hours.slice(start, start + placing + 8)
  const next24 = forecast.hours.slice(start, start + 24)
  if (open.length < placing + 4) return null
  const peakEvap = Math.max(...open.map((row) => evaporationRate(input.concreteTempF, row.temp, row.rh, row.wind)))
  const maxTemp = Math.max(...open.map((row) => row.temp))
  const minNext24 = Math.min(...next24.map((row) => row.temp))
  const rainChance = Math.max(...early.map((row) => (row.precip >= 0.01 ? Math.max(row.pop, 60) : row.pop * 0.5)))
  const setHours = setTimeHours(early.reduce((sum, row) => sum + row.temp, 0) / early.length)

  const crack = Math.min(0.4, Math.max(0, peakEvap - 0.1) * 2)
  const wash = Math.min(0.5, (rainChance / 100) * 0.5)
  const freeze = Math.min(0.4, Math.max(0, 40 - minNext24) * 0.015)
  const hot = Math.min(0.25, Math.max(0, maxTemp - 90) * 0.02)
  const riskPct = 1 - (1 - crack) * (1 - wash) * (1 - freeze) * (1 - hot)
  const reworkCost = input.volumeCy * input.costPerCy * REWORK_FACTOR * riskPct
  const setDragCost = Math.max(0, setHours - 6) * input.crewBurn
  const daysMoved = Math.abs(diffDays(input.date, date))
  const shiftCost = daysMoved * input.crewBurn * 0.75 + Math.max(0, 6 - hour) * input.crewBurn * 0.5
  const drivers: string[] = []
  if (peakEvap > 0.2) drivers.push(`Evaporation ${peakEvap.toFixed(2)} is past the 0.20 limit`)
  else if (peakEvap > 0.1) drivers.push(`Evaporation ${peakEvap.toFixed(2)} needs fogging or windbreaks`)
  if (rainChance >= 30) drivers.push(`${rainChance.toFixed(0)}% rain exposure before it sets`)
  if (minNext24 < 40) drivers.push(`Falls to ${minNext24.toFixed(0)}°F in the first 24 hrs`)
  if (maxTemp > 90) drivers.push(`${maxTemp.toFixed(0)}°F during placement`)
  if (setHours > 8) drivers.push(`About ${setHours.toFixed(1)} hrs to initial set, so finishers wait`)
  return { date, hour, peakEvap, minNext24, maxTemp, rainChance, setHours, riskPct, reworkCost, setDragCost, shiftCost, total: reworkCost + setDragCost + shiftCost, drivers }
}

export function solvePour(forecast: Forecast, input: PourInputs, now = new Date()): PourResult {
  const planned = evaluatePour(forecast, input, input.date, input.startHour)
  let best = planned
  const first = forecast.hours[0]?.date ?? input.date
  const nowHour = now.getHours() + 1
  for (let day = 0; day < 7; day += 1) {
    const date = addDays(first, day)
    if (isSunday(date)) continue
    for (let hour = 5; hour <= 13; hour += 1) {
      if (day === 0 && hour <= nowHour) continue
      const option = evaluatePour(forecast, input, date, hour)
      if (option && (!best || option.total < best.total - 1)) best = option
    }
  }
  const from = best ? forecast.hours.findIndex((row) => row.date === best.date && row.hour === best.hour) : 0
  return {
    planned,
    best,
    savings: planned && best ? Math.max(0, planned.total - best.total) : 0,
    hoursMoved: planned && best ? diffDays(planned.date, best.date) * 24 + (best.hour - planned.hour) : 0,
    strengthDays: daysToSevenDayStrength(forecast.hours.slice(Math.max(0, from))),
  }
}

export function pourLabel(window: PourWindow): string {
  return `${shortDate(window.date)} at ${clock(window.hour)}`
}

/** Seasonal sample used when Open-Meteo cannot be reached: a dry day, a windy day, then a storm. */
export function sampleForecast(lat: number, lon: number, firstDate: string): Forecast {
  const month = new Date(`${firstDate}T12:00:00`).getMonth()
  const season = (1 - Math.cos(((month - 0.5) / 12) * 2 * Math.PI)) / 2
  const meanHigh = 64 + season * 38 - Math.max(0, Math.abs(lat) - 32) * 1.3
  const hours: HourPoint[] = []
  for (let day = 0; day < 7; day += 1) {
    const storm = day === 3
    const windy = day === 1 || day === 2
    const high = meanHigh + [0, 3, 1, -9, -7, -3, 0][day]
    const low = high - (storm ? 14 : 27)
    for (let hour = 0; hour < 24; hour += 1) {
      const sun = Math.max(0, Math.sin(((hour - 7) / 15) * Math.PI))
      const temp = low + (high - low) * (hour >= 7 && hour <= 22 ? sun : 0)
      const rh = storm ? 82 - sun * 18 : 52 - sun * 34
      const raining = storm && hour >= 10 && hour <= 17
      const wind = (windy ? 9 : 4) + sun * (windy ? 14 : 5)
      const c = ((temp - 32) * 5) / 9
      const gamma = Math.log(rh / 100) + (17.62 * c) / (243.12 + c)
      const dew = (((243.12 * gamma) / (17.62 - gamma)) * 9) / 5 + 32
      hours.push({ date: addDays(firstDate, day), hour, temp, rh, dew, precip: raining ? 0.09 : 0, pop: raining ? 80 : storm ? 45 : 5, wind, gust: wind * 1.5 })
    }
  }
  return { lat, lon, source: 'sample', fetchedAt: new Date().toISOString(), hours }
}
