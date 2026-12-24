import { addWorkdays } from './shared/lib/format'

export { addWorkdays }

interface LocalParts {
  date: string
  hour: number
  minute: number
}

const formats = new Map<string, Intl.DateTimeFormat>()

export function localParts(timezone: string, at = new Date()): LocalParts {
  let format = formats.get(timezone)
  if (!format) {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    formats.set(timezone, format)
  }
  const part = Object.fromEntries(format.formatToParts(at).map((row) => [row.type, row.value]))
  return { date: `${part.year}-${part.month}-${part.day}`, hour: Number(part.hour), minute: Number(part.minute) }
}

export const localDate = (timezone: string, at = new Date()): string => localParts(timezone, at).date

/**
 * The shared modules ask the runtime for "today". On a UTC server that turns into tomorrow every evening in Arizona.
 * Node rereads TZ when it is assigned, and fn is synchronous, so no other request can run while it is changed.
 */
export function inTimezone<T>(timezone: string, fn: () => T): T {
  const before = process.env.TZ
  process.env.TZ = timezone
  try {
    return fn()
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
}
