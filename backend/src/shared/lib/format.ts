// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
export function money(value: number, digits = 0): string {
  return value.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function moneyExact(value: number): string {
  return money(value, 2)
}

export function qty(value: number, digits = 2): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function pct(value: number, digits = 1): string {
  return `${value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`
}

export function num(value: number, digits = 1): string {
  return value.toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function parseNum(value: string): number {
  const n = Number(value.replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

export function uid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}`
}

/** Calendar date in the viewer's own time zone. UTC would flip the crew to tomorrow every evening. */
export function localIso(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

export function todayIso(): string {
  return localIso(new Date())
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T00:00:00`)
  const to = new Date(`${toIso}T00:00:00`)
  return Math.max(0, Math.round((to.getTime() - from.getTime()) / 86_400_000))
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`)
  date.setDate(date.getDate() + days)
  return localIso(date)
}

export function startOfWeek(iso = todayIso()): string {
  const date = new Date(`${iso}T00:00:00`)
  const day = date.getDay()
  const diff = day === 0 ? -6 : 1 - day
  date.setDate(date.getDate() + diff)
  return localIso(date)
}

export function weekdayLabel(iso: string): string {
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short' })
}

export function weekDates(weekStart: string): string[] {
  return Array.from({ length: 6 }, (_, index) => addDays(weekStart, index))
}

export const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const

export function csvEscape(value: string | number): string {
  const text = String(value ?? '')
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

export function downloadText(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

export function downloadCsv(filename: string, rows: Array<Array<string | number>>): void {
  const content = rows.map((row) => row.map(csvEscape).join(',')).join('\n')
  downloadText(filename, content, 'text/csv;charset=utf-8')
}

export function downloadJson(filename: string, data: unknown): void {
  downloadText(filename, JSON.stringify(data, null, 2), 'application/json')
}

export function diffDays(fromIso: string, toIso: string): number {
  const from = new Date(`${fromIso}T12:00:00`)
  const to = new Date(`${toIso}T12:00:00`)
  return Math.round((to.getTime() - from.getTime()) / 86_400_000)
}

export function isSunday(iso: string): boolean {
  return new Date(`${iso}T12:00:00`).getDay() === 0
}

/** Crews work Monday through Saturday. On a Sunday the board opens on Monday. */
export function workdayToday(): string {
  const today = todayIso()
  return isSunday(today) ? addDays(today, 1) : today
}

export function addWorkdays(iso: string, count: number): string {
  let date = iso
  const step = count >= 0 ? 1 : -1
  for (let left = Math.abs(count); left > 0; ) {
    date = addDays(date, step)
    if (!isSunday(date)) left -= 1
  }
  return date
}

export function workdaysBetween(fromIso: string, toIso: string): number {
  const span = diffDays(fromIso, toIso)
  const step = span >= 0 ? 1 : -1
  let count = 0
  let date = fromIso
  for (let left = Math.abs(span); left > 0; left -= 1) {
    date = addDays(date, step)
    if (!isSunday(date)) count += step
  }
  return count
}

export function clock(hour: number): string {
  const whole = Math.floor(hour)
  const minutes = Math.round((hour - whole) * 60)
  const h = (whole + Math.floor(minutes / 60)) % 24
  const m = minutes % 60
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export function shortDate(iso: string, locale = 'en-US'): string {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric' })
}

export function stamp(iso: string): string {
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}
