// Copied from app-src/src by scripts/sync-shared.mjs. Edit the original, then run `npm run sync:shared`.
import pricing from '../config/pricing.json'
import type { EconomicsInputs, ModelTier, SpendCaps, UsageEvent, UsageKind } from '../typesOps'
import { uid } from './format'

export { pricing }

export interface CallSize {
  inputTokens: number
  cachedTokens: number
  outputTokens: number
}

export function llmCost(tier: Exclude<ModelTier, 'rules'>, size: CallSize): number {
  const rate = pricing.llm[tier]
  const fresh = Math.max(0, size.inputTokens - size.cachedTokens)
  return (fresh * rate.inputPerM + size.cachedTokens * rate.cachedPerM + size.outputTokens * rate.outputPerM) / 1_000_000
}

export const sttCost = (seconds: number) => (seconds / 3600) * pricing.stt.perAudioHour
export const smsCost = (segments: number) => segments * (pricing.sms.perSegment + pricing.sms.carrierFee)

/** Typical request sizes. Input is mostly the harness prompt and schema, which is why caching pays. */
export const CALLS = {
  distill: { inputTokens: 2600, outputTokens: 520 },
  briefing: { inputTokens: 3400, outputTokens: 450 },
  claim: { inputTokens: 24_000, outputTokens: 3800 },
} as const

/** Reasoning models bill their thinking as output. */
const REASONING_OVERHEAD = 3.2
const PHOTO_MB = 2.6
const VIDEO_MB_PER_MIN = 60
const AUDIO_MB_PER_MIN = 0.24
/** Spanish texts use a 70-character segment, so a shift brief averages about three. */
const SMS_SEGMENTS = 3

export interface CostLine {
  id: string
  label: string
  detail: string
  monthly: number
}

export interface EconomicsResult {
  lines: CostLine[]
  variable: number
  fixed: number
  total: number
  revenue: number
  grossMargin: number
  grossMarginPct: number
  costPerSeat: number
  costPerVoiceMinute: number
  voiceMinutes: number
  llmCalls: number
  /** The same work with every call on the reasoning model, no rules, and no cache. */
  naiveLlm: number
  routedLlm: number
  routingSavings: number
  /** Lowest price that still clears an 80% gross margin. */
  floorPrice: number
  clientSavings: number
  firstProjectCost: number
  clientRoi: number
  paybackDays: number
}

export function solveEconomics(input: EconomicsInputs, monthsPerProject = 6): EconomicsResult {
  const seats = Math.max(0, input.seats)
  const seatDays = seats * input.workdays
  const share = (pct: number) => Math.min(1, Math.max(0, pct / 100))
  const cache = share(input.cachePct)
  const toModel = 1 - share(input.rulesPct)
  const premium = share(input.reasoningPct)

  const notes = seatDays * input.notesPerSeatDay
  const briefings = seatDays * input.briefingsPerSeatDay
  const cost = (kind: keyof typeof CALLS, tier: 'fast' | 'reasoning', cached: number) => {
    const size = CALLS[kind]
    return llmCost(tier, { inputTokens: size.inputTokens, cachedTokens: size.inputTokens * cached, outputTokens: size.outputTokens * (tier === 'reasoning' ? REASONING_OVERHEAD : 1) })
  }
  const routed = (kind: 'distill' | 'briefing', count: number) => count * toModel * ((1 - premium) * cost(kind, 'fast', cache) + premium * cost(kind, 'reasoning', cache))
  const claims = input.claimsPerMonth * cost('claim', 'reasoning', 0)
  const distill = routed('distill', notes)
  const briefs = routed('briefing', briefings)
  const naiveLlm = notes * cost('distill', 'reasoning', 0) + briefings * cost('briefing', 'reasoning', 0) + claims

  const voiceMinutes = seatDays * input.voiceMinPerSeatDay
  const stt = sttCost(voiceMinutes * 60)
  const sms = smsCost(seatDays * input.smsPerSeatDay * SMS_SEGMENTS)
  const gbPerMonth = (seatDays * input.photosPerSeatDay * PHOTO_MB + seats * input.videoMinPerSeatMonth * VIDEO_MB_PER_MIN + voiceMinutes * AUDIO_MB_PER_MIN) / 1000
  // Evidence piles up until retention ends, so price the steady state, plus one viewing of each new file.
  const storage = gbPerMonth * Math.max(1, input.retentionMonths) * pricing.storage.perGbMonth + gbPerMonth * pricing.storage.egressPerGb

  const lines: CostLine[] = [
    { id: 'distill', label: 'Voice cleanup and distillation', detail: `${Math.round(notes * toModel).toLocaleString('en-US')} model calls, ${Math.round(notes * (1 - toModel)).toLocaleString('en-US')} answered by rules`, monthly: distill },
    { id: 'briefs', label: 'Role briefings', detail: `${Math.round(briefings * toModel).toLocaleString('en-US')} model calls`, monthly: briefs },
    { id: 'claims', label: 'Claims and complex memos', detail: `${input.claimsPerMonth} on ${pricing.llm.reasoning.model}`, monthly: claims },
    { id: 'stt', label: 'Speech to text', detail: `${Math.round(voiceMinutes).toLocaleString('en-US')} minutes`, monthly: stt },
    { id: 'sms', label: 'Text messages', detail: `${Math.round(seatDays * input.smsPerSeatDay * SMS_SEGMENTS).toLocaleString('en-US')} segments`, monthly: sms },
    { id: 'storage', label: 'Photo and video evidence', detail: `${Math.round(gbPerMonth * input.retentionMonths).toLocaleString('en-US')} GB kept`, monthly: storage },
    { id: 'hosting', label: 'Hosting share', detail: 'Database, API, backups, monitoring', monthly: input.hostingMonthly },
    { id: 'support', label: 'Support share', detail: 'People time for this client', monthly: input.supportMonthly },
  ]
  const variable = distill + briefs + claims + stt + sms + storage
  const fixed = input.hostingMonthly + input.supportMonthly
  const total = variable + fixed
  const revenue = input.priceMonthly
  const clientSavings = (input.projectValue * input.savingsPct) / 100
  const firstProjectCost = input.priceMonthly * monthsPerProject + input.setupFee
  const dailySavings = clientSavings / (monthsPerProject * 30.4)
  const dailyNet = dailySavings - input.priceMonthly / 30.4
  return {
    lines,
    variable,
    fixed,
    total,
    revenue,
    grossMargin: revenue - total,
    grossMarginPct: revenue > 0 ? ((revenue - total) / revenue) * 100 : 0,
    costPerSeat: seats > 0 ? total / seats : 0,
    costPerVoiceMinute: voiceMinutes > 0 ? (stt + distill) / voiceMinutes : 0,
    voiceMinutes,
    llmCalls: (notes + briefings) * toModel + input.claimsPerMonth,
    naiveLlm,
    routedLlm: distill + briefs + claims,
    routingSavings: Math.max(0, naiveLlm - (distill + briefs + claims)),
    floorPrice: total / 0.2,
    clientSavings,
    firstProjectCost,
    clientRoi: firstProjectCost > 0 ? clientSavings / firstProjectCost : 0,
    paybackDays: dailyNet > 0 ? input.setupFee / dailyNet : clientSavings >= firstProjectCost ? monthsPerProject * 30.4 : Infinity,
  }
}

export type CapLevel = 'ok' | 'soft' | 'hard' | 'capped'

export interface SpendStatus {
  today: number
  month: number
  dailyPct: number
  monthlyPct: number
  level: CapLevel
}

export function spendStatus(usage: UsageEvent[], caps: SpendCaps, now = new Date()): SpendStatus {
  const dayKey = now.toDateString()
  let today = 0
  let month = 0
  for (const row of usage) {
    const at = new Date(row.at)
    if (at.getFullYear() !== now.getFullYear() || at.getMonth() !== now.getMonth()) continue
    month += row.costUsd
    if (at.toDateString() === dayKey) today += row.costUsd
  }
  const dailyPct = caps.dailyUsd > 0 ? (today / caps.dailyUsd) * 100 : 100
  const monthlyPct = caps.monthlyUsd > 0 ? (month / caps.monthlyUsd) * 100 : 100
  const worst = Math.max(dailyPct, monthlyPct)
  return { today, month, dailyPct, monthlyPct, level: worst >= 100 ? 'capped' : worst >= caps.hardAlertPct ? 'hard' : worst >= caps.softAlertPct ? 'soft' : 'ok' }
}

/** Where the circuit breaker sends a call. Reasoning is the first thing to go, and rules always work. */
export function routeTier(wanted: ModelTier, level: CapLevel): ModelTier {
  if (level === 'capped') return 'rules'
  if (level === 'hard' && wanted === 'reasoning') return 'fast'
  return wanted
}

export function usageEvent(partial: Partial<UsageEvent> & { kind: UsageKind; harnessId: string; role: string }): UsageEvent {
  return { id: uid('us'), at: new Date().toISOString(), provider: 'local', model: 'rules', inputTokens: 0, cachedTokens: 0, outputTokens: 0, audioSeconds: 0, storageBytes: 0, messages: 0, costUsd: 0, simulated: true, ...partial }
}

/** The API calls one voice note would have triggered, priced at list. */
export function meterVoice(role: string, audioSeconds: number, characters: number, level: CapLevel): UsageEvent[] {
  const tier = routeTier('fast', level)
  const rows: UsageEvent[] = []
  if (audioSeconds > 0 && tier !== 'rules') {
    rows.push(usageEvent({ kind: 'stt', harnessId: 'voice', role, provider: pricing.stt.provider, model: pricing.stt.model, audioSeconds, costUsd: sttCost(audioSeconds) }))
  }
  if (tier !== 'rules') {
    const size = { inputTokens: CALLS.distill.inputTokens + Math.round(characters / 3.6), cachedTokens: 2000, outputTokens: CALLS.distill.outputTokens }
    rows.push(usageEvent({ kind: 'llm', harnessId: 'voice', role, provider: pricing.llm.fast.provider, model: pricing.llm.fast.model, ...size, costUsd: llmCost('fast', size) }))
  } else {
    rows.push(usageEvent({ kind: 'llm', harnessId: 'voice', role }))
  }
  return rows
}

export function defaultEconomics(seats: number): EconomicsInputs {
  return {
    seats,
    priceMonthly: seats * 149,
    workdays: 22,
    voiceMinPerSeatDay: 6,
    notesPerSeatDay: 4,
    photosPerSeatDay: 5,
    videoMinPerSeatMonth: 6,
    smsPerSeatDay: 1.5,
    claimsPerMonth: 12,
    briefingsPerSeatDay: 1.4,
    rulesPct: 55,
    reasoningPct: 4,
    cachePct: 65,
    retentionMonths: 24,
    hostingMonthly: 420,
    supportMonthly: 600,
    setupFee: 4500,
    projectValue: 3_000_000,
    savingsPct: 1.8,
  }
}

export function defaultCaps(): SpendCaps {
  return { dailyUsd: 25, monthlyUsd: 400, softAlertPct: 70, hardAlertPct: 90 }
}
