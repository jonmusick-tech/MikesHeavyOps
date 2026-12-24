// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
/** Words a noisy jobsite turns into other words. `near` must appear in the transcript before we suggest the swap. */
export interface SoundAlike {
  heard: RegExp
  meant: string
  near: RegExp
  reason: string
  /** Leave the choice to a person because both readings are plausible on a jobsite. */
  confirm?: boolean
}

export const SOUND_ALIKES: SoundAlike[] = [
  { heard: /\bclutch\b/g, meant: 'caliche', near: /excavator|dig|trench|bench|ground|bucket|336|hammer|concrete/, reason: 'Engine noise turns "caliche" into "clutch"' },
  { heard: /\bbench(?:es)?\b/g, meant: 'trench', near: /pipe|dig|excavator|shor|spoil|caliche|clutch|bedding|box/, reason: '"Trench" and "bench" sound alike, and both are excavation terms', confirm: true },
  { heard: /\bpoor(?:ed|ing|s)?\b/g, meant: 'pour', near: /concrete|slab|footing|headwall|slurry|yards|finisher|mix/, reason: '"Pour" transcribed as "poor"' },
  { heard: /\b(?:gray|grey)\b/g, meant: 'grade', near: /check|blade|stake|slope|elevation|east|west|finish|laser/, reason: '"Grade" transcribed as "gray"' },
  { heard: /\btravel\b/g, meant: 'gravel', near: /bedding|yard|ton|load|truck|base|pipe/, reason: '"Gravel" transcribed as "travel"' },
  { heard: /\bpie\b/g, meant: 'psi', near: /mix|concrete|thousand|\d000|test|pressure|strength/, reason: '"PSI" transcribed as "pie"' },
  { heard: /\b(?:re-bar|ree bar|reebar|reboar|reba)\b/g, meant: 'rebar', near: /./, reason: '"Rebar" transcribed phonetically' },
  { heard: /\bback row\b/g, meant: 'backhoe', near: /./, reason: '"Backhoe" transcribed as "back row"' },
  { heard: /\bcurve\b/g, meant: 'curb', near: /gutter|form|pour|concrete|ramp/, reason: '"Curb" transcribed as "curve"' },
  { heard: /\bsore line\b/g, meant: 'sewer line', near: /./, reason: '"Sewer" transcribed as "sore"' },
  { heard: /\bsanja\b/g, meant: 'zanja', near: /./, reason: 'Phonetic spelling of "zanja" (trench)' },
  { heard: /\bbarilla\b/g, meant: 'varilla', near: /./, reason: 'Phonetic spelling of "varilla" (rebar)' },
  { heard: /\btimbra\b/g, meant: 'cimbra', near: /./, reason: '"Cimbra" (formwork) misheard' },
  { heard: /\bgraba\b/g, meant: 'grava', near: /./, reason: 'Phonetic spelling of "grava" (gravel)' },
]

export interface GlossTerm {
  es: RegExp
  term: string
  en: string
}

/** Jobsite Spanish that shows up inside English sentences. */
export const GLOSSARY: GlossTerm[] = [
  { es: /\bzanjas?\b/g, term: 'zanja', en: 'trench' },
  { es: /\bcuadrillas?\b/g, term: 'cuadrilla', en: 'crew' },
  { es: /\bretro(?:excavadora)?s?\b/g, term: 'retro', en: 'backhoe' },
  { es: /\bgravas?\b/g, term: 'grava', en: 'gravel' },
  { es: /\bcolados?\b/g, term: 'colado', en: 'concrete pour' },
  { es: /\bcimbras?\b/g, term: 'cimbra', en: 'formwork' },
  { es: /\bvarillas?\b/g, term: 'varilla', en: 'rebar' },
  { es: /\bcompactadoras?\b/g, term: 'compactadora', en: 'compactor' },
  { es: /\btopografos?\b/g, term: 'topógrafo', en: 'surveyor' },
  { es: /\bpalos\b/g, term: 'palos', en: 'pipe sticks' },
  { es: /\bcoples?\b/g, term: 'cople', en: 'coupling' },
  { es: /\btuberias?\b/g, term: 'tubería', en: 'pipe' },
  { es: /\bpipa\b/g, term: 'pipa', en: 'water truck' },
  { es: /\brevolvedora\b/g, term: 'revolvedora', en: 'mixer' },
  { es: /\bmanguera\b/g, term: 'manguera', en: 'hose' },
  { es: /\bmayordomo\b/g, term: 'mayordomo', en: 'foreman' },
]

/** Word-level gloss for live speech. Domain terms and common verbs only, so it is labeled as a gloss, not a translation. */
const PAIRS: [string, string][] = [
  ['excavadora', 'excavator'], ['zanja', 'trench'], ['cuadrilla', 'crew'], ['grava', 'gravel'], ['colado', 'pour'], ['cimbra', 'formwork'],
  ['varilla', 'rebar'], ['tubería', 'pipe'], ['concreto', 'concrete'], ['horas', 'hours'], ['hora', 'hour'], ['mañana', 'tomorrow'], ['hoy', 'today'],
  ['ayer', 'yesterday'], ['necesitamos', 'we need'], ['faltan', 'we are short'], ['terminamos', 'we finished'], ['empezamos', 'we started'],
  ['trabajamos', 'we worked'], ['enfermo', 'sick'], ['lluvia', 'rain'], ['viento', 'wind'], ['calor', 'heat'], ['agua', 'water'], ['camión', 'truck'],
  ['camiones', 'trucks'], ['operador', 'operator'], ['peón', 'laborer'], ['pies', 'feet'], ['yardas', 'yards'], ['toneladas', 'tons'], ['pulgadas', 'inches'],
  ['máquina', 'machine'], ['descompuesta', 'broken down'], ['retraso', 'delay'], ['tarde', 'late'], ['acero', 'steel'], ['inspector', 'inspector'],
  ['trabajo', 'job'], ['tarea', 'task'], ['agregar', 'add'], ['agrega', 'add'], ['nuevo', 'new'], ['nueva', 'new'], ['y', 'and'], ['con', 'with'],
  ['de', 'of'], ['para', 'for'], ['la', 'the'], ['el', 'the'], ['los', 'the'], ['las', 'the'], ['en', 'in'], ['no', 'no'], ['cople', 'coupling'], ['coples', 'couplings'],
]

const TO_EN = new Map(PAIRS.map(([es, en]) => [es.normalize('NFD').replace(/[\u0300-\u036f]/g, ''), en]))
const TO_ES = new Map<string, string>()
for (const [es, en] of PAIRS) if (!TO_ES.has(en)) TO_ES.set(en, es)

export function gloss(text: string, to: 'en' | 'es'): string {
  const table = to === 'en' ? TO_EN : TO_ES
  return text.replace(/[\p{L}]+/gu, (word) => {
    const key = word.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    const hit = table.get(key)
    if (!hit) return word
    return word[0] === word[0].toUpperCase() ? hit[0].toUpperCase() + hit.slice(1) : hit
  })
}

const ES_HINTS = /\b(el|la|los|las|que|de|en|una?|con|por|para|hoy|manana|horas?|zanja|cuadrilla|trabajamos|pusimos|faltan|necesitamos|se|del|pies|agrega|tarde|buenas|habla|nos|esta|como|mil)\b/g
const EN_HINTS = /\b(the|and|we|to|of|is|on|for|this|at|with|need|hours?|crew|got|out|they|it|that|add|a|was|our|about|tomorrow)\b/g

export function detectLang(folded: string): 'en' | 'es' | 'mixed' {
  const es = folded.match(ES_HINTS)?.length ?? 0
  const en = folded.match(EN_HINTS)?.length ?? 0
  const total = es + en
  if (total === 0) return 'en'
  if (es / total >= 0.8) return 'es'
  return en / total >= 0.85 ? 'en' : 'mixed'
}
