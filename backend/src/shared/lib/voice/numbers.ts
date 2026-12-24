// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import { tokenize, type Token } from './text'

export interface NumberSpan {
  value: number
  start: number
  end: number
  /** Written as words, so the speech engine decided on it by sound. */
  spoken: boolean
}

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  cero: 0, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13,
  catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiuno: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
}
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90,
}
const HUNDREDS: Record<string, number> = {
  hundred: 100,
  cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300, trescientas: 300, cuatrocientos: 400, cuatrocientas: 400,
  quinientos: 500, quinientas: 500, seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800,
  ochocientas: 800, novecientos: 900, novecientas: 900,
}

/** Words that are digits in one language and ordinary words in the other. Only counted next to a unit. */
const RISKY = new Set(['once', 'one'])
const UNIT_WORD = /^(hours?|hrs?|horas?|feet|foot|ft|pies?|yards?|yardas?|tons?|toneladas?|sticks?|palos?|loads?|viajes?|guys|inch(es)?|pulgadas?|minutes?|minutos?|sixty|hundred|and|y|point|am|pm|a|p)$/

type Kind = 'unit' | 'tens' | 'hundreds' | 'digits'

function read(token: Token): { kind: Kind; value: number } | null {
  if (/^\d/.test(token.text)) {
    if (/[:+]/.test(token.text)) return null
    const value = Number(token.text.replace(/,(?=\d{3})/g, ''))
    return Number.isFinite(value) ? { kind: 'digits', value } : null
  }
  if (token.folded in UNITS) return { kind: 'unit', value: UNITS[token.folded] }
  if (token.folded in TENS) return { kind: 'tens', value: TENS[token.folded] }
  if (token.folded in HUNDREDS) return { kind: 'hundreds', value: HUNDREDS[token.folded] }
  return null
}

export function findNumbers(text: string): NumberSpan[] {
  const tokens = tokenize(text)
  const spans: NumberSpan[] = []
  const adjacent = (i: number) => /^[\s-]*$/.test(text.slice(tokens[i - 1]?.end ?? 0, tokens[i]?.start ?? 0))
  let i = 0
  while (i < tokens.length) {
    const first = read(tokens[i])
    const lonely = RISKY.has(tokens[i].folded) && !(tokens[i + 1] && (UNIT_WORD.test(tokens[i + 1].folded) || (read(tokens[i + 1])?.value ?? 0) >= 10))
    if (!first || lonely) {
      i += 1
      continue
    }
    let total = 0
    let current = first.value
    let last: Kind = first.kind
    let lastValue = first.value
    let j = i + 1
    for (; j < tokens.length && adjacent(j); j += 1) {
      const word = tokens[j].folded
      const next = read(tokens[j])
      if (word === 'hundred' && last !== 'hundreds') {
        current *= 100
        last = 'hundreds'
      } else if (word === 'thousand' || word === 'mil') {
        total += current * 1000
        current = 0
        last = 'hundreds'
      } else if (word === 'million' || word === 'millones' || word === 'millon') {
        total = (total + current) * 1_000_000
        current = 0
        last = 'hundreds'
      } else if ((word === 'point' || word === 'punto') && tokens[j + 1] && read(tokens[j + 1])) {
        const digit = read(tokens[j + 1])!.value
        current += digit / 10 ** String(digit).length
        j += 1
        last = 'digits'
      } else if ((word === 'and' || word === 'y') && tokens[j + 1]) {
        const after = tokens[j + 1].folded
        if (after === 'media' || after === 'medio' || after === 'half' || (after === 'a' && tokens[j + 2]?.folded === 'half')) {
          current += 0.5
          j += after === 'a' ? 2 : 1
          last = 'digits'
          j += 1
          break
        }
        const follow = read(tokens[j + 1])
        const joins = follow && ((word === 'y' && last === 'tens' && follow.kind === 'unit' && follow.value < 10) || (word === 'and' && last === 'hundreds' && follow.kind !== 'digits' && follow.value < 100))
        if (!joins) break
        continue
      } else if (next && next.kind !== 'digits' && last !== 'digits') {
        if (last === 'tens' && next.kind === 'unit' && next.value > 0 && next.value < 10) current += next.value
        else if (last === 'hundreds' && next.value < 100) current += next.value
        else if (last === 'hundreds' && current === 0) current += next.value
        // "One sixty" and "three thirty six" are how crews say 160 and 336.
        else if (last === 'unit' && lastValue > 0 && lastValue < 10 && next.value >= 10 && next.value < 100 && current < 10) current = current * 100 + next.value
        else break
        last = next.kind
        lastValue = next.value
      } else {
        break
      }
    }
    spans.push({ value: Math.round((total + current) * 1000) / 1000, start: tokens[i].start, end: tokens[j - 1].end, spoken: first.kind !== 'digits' })
    i = j
  }
  return spans
}

/** Same sentence with number words written as digits, for pattern matching. */
export function withDigits(text: string): string {
  let out = ''
  let at = 0
  for (const span of findNumbers(text)) {
    out += text.slice(at, span.start) + String(span.value)
    at = span.end
  }
  return out + text.slice(at)
}

/** The other number a listener would most likely confuse this one with, or null when it is distinct. */
export function soundsLike(value: number, spanish: boolean): number | null {
  const whole = Math.trunc(value)
  if (whole !== value || whole <= 0) return null
  const hundreds = Math.floor(whole / 100) * 100
  const rest = whole - hundreds
  if (rest >= 13 && rest <= 19) return hundreds + (rest - 10) * 10
  if (rest >= 30 && rest <= 90 && rest % 10 === 0) {
    if (spanish && rest === 60) return hundreds + 70
    if (spanish && rest === 70) return hundreds + 60
    return hundreds + rest / 10 + 10
  }
  if (spanish && rest === 2) return hundreds + 12
  if (spanish && rest === 12) return hundreds + 2
  return null
}
