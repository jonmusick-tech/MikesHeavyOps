import pricing from '../shared/config/pricing.json'
import { llmCost } from '../shared/lib/economics'
import type { ModelTier } from '../shared/typesOps'

export { llmCost, smsCost } from '../shared/lib/economics'

/** Tokens a reasoning model may think with. xAI does not count these against max_output_tokens but does bill them as output. */
export const REASONING_ALLOWANCE = 12_000

/** Upper bound for one call. Two bytes per token is lower than real text ever averages, so the reserve errs high. */
export function llmCeiling(tier: Exclude<ModelTier, 'rules'>, promptBytes: number, maxOutputTokens: number): number {
  return llmCost(tier, { inputTokens: Math.ceil(promptBytes / 2) + 200, cachedTokens: 0, outputTokens: maxOutputTokens + (tier === 'reasoning' ? REASONING_ALLOWANCE : 0) })
}

/** Length is unknown until the provider answers. 16 kbps is lower than any phone records, so this errs long, up to four hours. */
export const audioCeilingSeconds = (bytes: number): number => Math.min(4 * 3600, Math.ceil(bytes / 2000))

export const audioCost = (seconds: number, usdPerHour: number): number => (seconds / 3600) * usdPerHour

const GSM7 = /^[\n\r !"#$%&'()*+,\-./0-9:;<=>?@A-Z_a-z\u00a1\u00a3\u00a4\u00a5\u00a7\u00bf\u00c4\u00c5\u00c6\u00c7\u00c9\u00d1\u00d6\u00d8\u00dc\u00df\u00e0\u00e4\u00e5\u00e6\u00e8\u00e9\u00ec\u00f1\u00f2\u00f6\u00f8\u00f9\u00fc]*$/

/** An accent outside the GSM alphabet (á, í, ó, ú) switches the whole text to 70-character segments. */
export function smsSegments(body: string): number {
  const [single, multi] = GSM7.test(body) ? [160, 153] : [70, 67]
  return body.length <= single ? 1 : Math.ceil(body.length / multi)
}

export const storageMonthCost = (bytes: number): number => (bytes / 1e9) * pricing.storage.perGbMonth
