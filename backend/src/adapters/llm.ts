import { z } from 'zod'
import type { CallSize } from '../shared/lib/economics'
import { REASONING_ALLOWANCE } from '../usage/pricing'
import type { ModelTier } from '../shared/typesOps'
import { ProviderError, requestJson, type Fetch } from './http'

export type CloudTier = Exclude<ModelTier, 'rules'>

export interface LlmRequest {
  tier: CloudTier
  system: string
  user: string
  schemaName: string
  schema: Record<string, unknown>
  maxOutputTokens: number
  /** Groups requests that share a prompt prefix, for the provider's prompt cache. */
  cacheKey: string
}

export interface LlmResponse {
  /** Untrusted. The caller validates it. Null when the model refused, was cut off, or returned something that is not JSON. */
  json: unknown
  tokens: CallSize
}

export interface LlmAdapter {
  readonly provider: string
  model(tier: CloudTier): string
  complete(request: LlmRequest): Promise<LlmResponse>
}

const count = z.number().int().min(0).max(10_000_000)
const responseSchema = z.object({
  status: z.string().optional(),
  output: z.array(z.object({ type: z.string(), content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional() })),
  usage: z.object({
    input_tokens: count,
    output_tokens: count,
    total_tokens: count.optional(),
    input_tokens_details: z.object({ cached_tokens: count.optional() }).nullish(),
  }),
})

const TIMEOUT_MS: Record<CloudTier, number> = { fast: 20_000, reasoning: 60_000 }

/** xAI Responses API. No tools are ever offered, and store:false keeps the conversation off the provider's response store. */
export function createXaiLlm(options: { fetch: Fetch; baseUrl: string; apiKey: string; models: Record<CloudTier, string> }): LlmAdapter {
  return {
    provider: 'xai',
    model: (tier) => options.models[tier],
    async complete(request) {
      const body = {
        model: options.models[request.tier],
        input: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        text: { format: { type: 'json_schema', name: request.schemaName, schema: request.schema, strict: true } },
        // The fast model can skip reasoning entirely. The reasoning model cannot, so it is kept low.
        reasoning: { effort: request.tier === 'fast' ? 'none' : 'low' },
        max_output_tokens: request.maxOutputTokens,
        prompt_cache_key: request.cacheKey,
        store: false,
      }
      const raw = await requestJson(
        options.fetch, 'xai', `${options.baseUrl}/responses`,
        { method: 'POST', headers: { authorization: `Bearer ${options.apiKey}`, 'content-type': 'application/json' }, body: JSON.stringify(body) },
        TIMEOUT_MS[request.tier],
      )
      const parsed = responseSchema.safeParse(raw)
      if (!parsed.success) throw new ProviderError('xai sent an unexpected response shape', { retryable: false, billed: 'unknown' })
      const { usage, output, status } = parsed.data
      // Reasoning tokens are billed as output. Some responses report them only in the total.
      const billedOutput = Math.max(usage.output_tokens, (usage.total_tokens ?? 0) - usage.input_tokens)
      const tokens: CallSize = {
        inputTokens: usage.input_tokens,
        cachedTokens: Math.min(usage.input_tokens, usage.input_tokens_details?.cached_tokens ?? 0),
        outputTokens: Math.min(billedOutput, 10 * (request.maxOutputTokens + REASONING_ALLOWANCE)),
      }
      const text = output.filter((item) => item.type === 'message').flatMap((item) => item.content ?? []).find((part) => part.type === 'output_text')?.text
      let json: unknown = null
      if (status !== 'incomplete' && text) {
        try {
          json = JSON.parse(text)
        } catch {
          json = null
        }
      }
      return { json, tokens }
    },
  }
}
