// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import type { AppState, Equipment } from '../../types'
import type { CrewTask } from '../../typesOps'
import { findNumbers } from './numbers'
import { fold, phonetic, similarity, tokenize } from './text'

export interface Match {
  id: string
  label: string
  start: number
  end: number
  heard: string
  confidence: number
  /** Other records that sound close enough to be worth asking about. */
  others: { id: string; label: string }[]
}

const COMMON = new Set(
  'the and that with this have from they will were what when your crew task hour hours need more real good okay just like then them there here than some about after before pipe tomorrow today morning para esta este como pero todo bien hoy horas manana dice habla buenas tardes tarde'.split(' '),
)

export function matchPeople(state: Pick<AppState, 'rateBook'>, text: string): Match[] {
  const people = state.rateBook.employees.filter((row) => row.active)
  const tokens = tokenize(text)
  const found: Match[] = []
  const taken = new Set<number>()
  const keys = people.map((row) => {
    const parts = row.name.split(/\s+/)
    return { row, full: phonetic(row.name), first: phonetic(parts[0]), last: phonetic(parts[parts.length - 1]) }
  })

  for (let i = 0; i + 1 < tokens.length; i += 1) {
    const heard = `${tokens[i].text} ${tokens[i + 1].text}`
    if (!/^[\s]+$/.test(text.slice(tokens[i].end, tokens[i + 1].start)) || /\d/.test(heard)) continue
    const key = phonetic(heard)
    const scored = keys
      .map((item) => ({ row: item.row, score: similarity(key, item.full), last: similarity(phonetic(tokens[i + 1].text), item.last) }))
      .sort((a, b) => b.score - a.score)
    const top = scored[0]
    if (!top || top.score < 0.74 || top.last < 0.55 || taken.has(i)) continue
    // "Andre was" is not "Andre Walsh": a lowercase second word has to be nearly exact.
    const second = tokens[i + 1].text
    if (second[0] === second[0].toLowerCase() && top.last < 0.8) continue
    const exact = fold(heard) === fold(top.row.name)
    taken.add(i)
    taken.add(i + 1)
    found.push({
      id: top.row.id,
      label: top.row.name,
      start: tokens[i].start,
      end: tokens[i + 1].end,
      heard: text.slice(tokens[i].start, tokens[i + 1].end),
      confidence: exact ? 1 : Math.min(0.9, top.score),
      others: exact ? [] : scored.slice(1, 3).filter((row) => row.score > 0.45).map((row) => ({ id: row.row.id, label: row.row.name })),
    })
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const word = tokens[i]
    // A bare name has to look like one: capitalized and not an everyday word.
    if (taken.has(i) || word.text.length < 3 || COMMON.has(word.folded) || word.text[0] !== word.text[0].toUpperCase() || /\d/.test(word.text)) continue
    const key = phonetic(word.text)
    const scored = keys
      .map((item) => ({ row: item.row, score: Math.max(similarity(key, item.first), similarity(key, item.last)) }))
      .filter((item) => item.score >= (word.text.length >= 5 ? 0.8 : 0.99))
      .sort((a, b) => b.score - a.score)
    const top = scored[0]
    if (!top || found.some((row) => row.id === top.row.id)) continue
    const ties = scored.filter((item) => item.score >= top.score - 0.01)
    found.push({
      id: top.row.id,
      label: top.row.name,
      start: word.start,
      end: word.end,
      heard: word.text,
      confidence: ties.length > 1 ? 0.5 : top.score >= 0.99 ? 0.95 : top.score * 0.9,
      others: scored.slice(1, 3).map((item) => ({ id: item.row.id, label: item.row.name })),
    })
  }
  return found.sort((a, b) => a.start - b.start)
}

const CLASS_WORDS: { klass: RegExp; words: RegExp }[] = [
  { klass: /mini/i, words: /\bmini[- ]?(?:ex\b|excavator|excavadora)?/g },
  { klass: /backhoe/i, words: /\bback ?hoe\b|\bback row\b|\bretro(?:excavadora)?\b/g },
  { klass: /excavator/i, words: /\bexcavator\b|\bexcavadora\b|\btrack ?hoe\b/g },
  { klass: /dozer/i, words: /\bdozer\b|\bbulldozer\b/g },
  { klass: /loader/i, words: /\bloader\b|\bcargador(?:a)?\b|\bpayloader\b/g },
  { klass: /grader/i, words: /\bgrader\b|\bblade\b|\bmotoconformadora\b/g },
  { klass: /roller|compactor/i, words: /\broller\b|\bcompactadora\b|\brodillo\b|\bcompactor\b/g },
  { klass: /paver/i, words: /\bpaver\b/g },
  { klass: /crane/i, words: /\bcrane\b|\bgrua\b/g },
  { klass: /truck/i, words: /\bwater truck\b|\bpipa\b/g },
]

const digitsOf = (unit: Equipment) => new Set(`${unit.code} ${unit.name} ${unit.makeModel}`.match(/\d{2,4}/g) ?? [])

export function matchEquipment(state: Pick<AppState, 'equipment'>, text: string, preferIds: string[] = []): Match[] {
  const live = state.equipment.filter((row) => row.status !== 'Retired')
  const folded = fold(text)
  const found: Match[] = []
  const add = (units: Equipment[], start: number, end: number, certain: boolean) => {
    if (!units.length || found.some((row) => row.start < end && start < row.end)) return
    const ranked = [...units].sort((a, b) => Number(preferIds.includes(b.id)) - Number(preferIds.includes(a.id)))
    const only = ranked.length === 1
    const known = found.find((row) => ranked.some((unit) => unit.id === row.id))
    if (known) return
    found.push({
      id: ranked[0].id,
      label: ranked[0].code,
      start,
      end,
      heard: text.slice(start, end),
      confidence: certain && only ? 1 : only ? 0.86 : preferIds.includes(ranked[0].id) ? 0.7 : 0.5,
      others: ranked.slice(1, 4).map((unit) => ({ id: unit.id, label: unit.code })),
    })
  }
  for (const unit of live) {
    const code = fold(unit.code).replace(/[-\s]/g, '[-\\s]?')
    const match = code ? folded.match(new RegExp(`(?<![a-z0-9])${code}(?![a-z0-9])`)) : null
    if (match?.index != null) add([unit], match.index, match.index + match[0].length, true)
  }
  for (const span of findNumbers(text)) {
    if (span.value < 100 || span.value > 9999) continue
    const after = folded.slice(span.end, span.end + 12)
    if (/\$\s*$/.test(folded.slice(0, span.start)) || /^\s*[ap]\.?m\b/.test(after)) continue
    if (/^\s*(feet|foot|ft|pies|hours|horas|yards|yardas|tons|tonel|dollar|dolar|psi|pie\b|an hour|la hora|lf\b)/.test(after)) continue
    const units = live.filter((unit) => digitsOf(unit).has(String(span.value)))
    add(units, span.start, span.end, false)
  }
  for (const entry of CLASS_WORDS) {
    for (const match of folded.matchAll(entry.words)) {
      const units = live.filter((unit) => entry.klass.test(unit.klass) || entry.klass.test(unit.name))
      const strict = /excavator/i.test(entry.klass.source) ? units.filter((unit) => !/mini/i.test(`${unit.klass} ${unit.name}`)) : units
      add(strict.length ? strict : units, match.index, match.index + match[0].length, false)
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

const STOP = new Set('the and for with from sta of to at in on de la el los las en y a con para del por'.split(' '))

function words(text: string): string[] {
  return tokenize(text)
    .map((row) => row.folded.replace(/(es|s|ing|ed)$/, ''))
    .filter((word) => word.length > 2 && !STOP.has(word))
}

export function rankTasks(tasks: CrewTask[], text: string): { task: CrewTask; score: number }[] {
  const said = new Set(words(text))
  return tasks
    .map((task) => {
      const score = (label: string) => {
        const need = words(label)
        return need.length ? need.filter((word) => said.has(word)).length / need.length : 0
      }
      return { task, score: Math.max(score(task.title), score(task.titleEs)) }
    })
    .sort((a, b) => b.score - a.score)
}
