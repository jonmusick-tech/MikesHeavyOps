import { localParts } from '../time'

function matches(field: string, value: number, min: number, max: number): boolean {
  const [range, step = '1'] = field.split('/')
  return range.split(',').some((part) => {
    const [from, to = field.includes('/') && part !== '*' && !part.includes('-') ? String(max) : part] = part === '*' ? [String(min), String(max)] : part.split('-')
    return value >= Number(from) && value <= Number(to) && (value - Number(from)) % Math.max(1, Number(step)) === 0
  })
}

/**
 * The most recent slot in the last `lookbackMinutes` that a five-field cron line matches, in the tenant's own clock.
 * The key is local wall time, so a job that runs every few minutes finds the same slot and the database dedupes on it.
 */
export function lastSlot(cron: string, timezone: string, now: Date, lookbackMinutes: number): string | null {
  const fields = cron.trim().split(/\s+/)
  if (fields.length !== 5) return null
  const [minute, hour, dom, month, dow] = fields
  for (let back = 0; back <= lookbackMinutes; back += 1) {
    const at = localParts(timezone, new Date(now.getTime() - back * 60_000))
    const [, m, d] = at.date.split('-').map(Number)
    const weekday = new Date(`${at.date}T12:00:00Z`).getUTCDay()
    const dayHit = dom !== '*' && dow !== '*'
      ? matches(dom, d, 1, 31) || matches(dow, weekday, 0, 6)
      : matches(dom, d, 1, 31) && (matches(dow, weekday, 0, 6) || (weekday === 0 && matches(dow, 7, 0, 7) && dow !== '*'))
    if (matches(minute, at.minute, 0, 59) && matches(hour, at.hour, 0, 23) && matches(month, m, 1, 12) && dayHit) {
      return `${at.date}T${String(at.hour).padStart(2, '0')}:${String(at.minute).padStart(2, '0')}`
    }
  }
  return null
}
