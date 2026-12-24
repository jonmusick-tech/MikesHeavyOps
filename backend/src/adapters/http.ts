export type Fetch = (url: string, init?: RequestInit) => Promise<Response>

/** `unknown` means the provider may have done the work and billed it: a timeout or a dropped connection after sending. */
export class ProviderError extends Error {
  retryable: boolean
  billed: 'no' | 'unknown'
  retryAfterMs: number
  constructor(message: string, options: { retryable: boolean; billed: 'no' | 'unknown'; retryAfterMs?: number }) {
    super(message)
    this.retryable = options.retryable
    this.billed = options.billed
    this.retryAfterMs = options.retryAfterMs ?? 0
  }
}

const MAX_RESPONSE_BYTES = 5_000_000

/** One JSON request with a deadline. Provider bodies are never put in an error, because they can echo a transcript. */
export async function requestJson(fetcher: Fetch, provider: string, url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  let response: Response
  try {
    response = await fetcher(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
    throw new ProviderError(`${provider} ${timedOut ? 'timed out' : 'could not be reached'}`, { retryable: !timedOut, billed: 'unknown' })
  }
  if (!response.ok) {
    await response.body?.cancel()
    const wait = Number(response.headers.get('retry-after'))
    throw new ProviderError(`${provider} returned ${response.status}`, {
      retryable: response.status === 408 || response.status === 429 || response.status >= 500,
      billed: 'no',
      retryAfterMs: Number.isFinite(wait) && wait > 0 ? Math.min(wait * 1000, 10_000) : 0,
    })
  }
  try {
    const text = await response.text()
    if (text.length > MAX_RESPONSE_BYTES) throw new Error('too large')
    return JSON.parse(text)
  } catch {
    throw new ProviderError(`${provider} sent an unreadable response`, { retryable: false, billed: 'unknown' })
  }
}

/** Opens after repeated failures so a dead provider costs one check, not a timeout per request. One call is let through to test it again. */
export class Breaker {
  private failures = 0
  private openUntil = 0
  private probing = false
  private readonly threshold: number
  private readonly coolMs: number
  private readonly now: () => number

  constructor(threshold = 4, coolMs = 30_000, now: () => number = Date.now) {
    this.threshold = threshold
    this.coolMs = coolMs
    this.now = now
  }

  allows(): boolean {
    if (this.failures < this.threshold) return true
    if (this.now() < this.openUntil || this.probing) return false
    this.probing = true
    return true
  }

  success(): void {
    this.failures = 0
    this.probing = false
  }

  /** The call was never sent, so it says nothing about the provider. */
  release(): void {
    this.probing = false
  }

  failure(): void {
    this.failures += 1
    this.probing = false
    if (this.failures >= this.threshold) this.openUntil = this.now() + this.coolMs
  }
}

/** Full jitter: a random wait up to the cap, so clients that failed together do not come back together. */
export const backoffMs = (attempt: number, retryAfterMs: number): number => retryAfterMs + Math.random() * Math.min(4000, 250 * 2 ** attempt)

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
