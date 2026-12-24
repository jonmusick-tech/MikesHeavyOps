// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
/** Lowercase and strip accents without changing string length, so offsets stay valid against the raw transcript. */
export function fold(text: string): string {
  let out = ''
  for (const ch of text) {
    const base = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    out += base.length === ch.length ? base : ch
  }
  return out
}

export interface Token {
  text: string
  folded: string
  start: number
  end: number
}

export function tokenize(text: string): Token[] {
  const list: Token[] = []
  for (const match of text.matchAll(/\d+(?:[.,:+]\d+)*|[\p{L}]+(?:['’][\p{L}]+)?/gu)) {
    list.push({ text: match[0], folded: fold(match[0]), start: match.index, end: match.index + match[0].length })
  }
  return list
}

/** Rough bilingual phonetic key: collapses the swaps speech engines make between English and Spanish names. */
export function phonetic(text: string): string {
  return fold(text)
    .replace(/ph/g, 'f')
    .replace(/ll/g, 'y')
    .replace(/qu|ck/g, 'k')
    .replace(/ce/g, 'se')
    .replace(/ci/g, 'si')
    .replace(/c/g, 'k')
    .replace(/z/g, 's')
    .replace(/v/g, 'b')
    .replace(/g(?=[ei])/g, 'h')
    .replace(/j/g, 'h')
    .replace(/(?<=\p{L})h/gu, '')
    .replace(/(.)\1+/g, '$1')
    .replace(/[^a-z0-9 ]/g, '')
}

export function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i]
    for (let j = 1; j <= b.length; j += 1) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = row
  }
  return prev[b.length]
}

export function similarity(a: string, b: string): number {
  const size = Math.max(a.length, b.length)
  return size === 0 ? 1 : 1 - distance(a, b) / size
}
