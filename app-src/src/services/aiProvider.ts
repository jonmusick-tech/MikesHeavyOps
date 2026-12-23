import type { AiSettings, AppState, RouteId } from '../types'

export type DiagnosticSeverity = 'info' | 'watch' | 'alert'

export interface CopilotLink {
  label: string
  route: RouteId
  estimateId?: string
  jobId?: string
  equipmentId?: string
}

export interface DiagnosticFinding {
  id: string
  area: 'bid' | 'job' | 'fleet' | 'dispatch' | 'safety'
  severity: DiagnosticSeverity
  title: string
  detail: string
  action?: string
  link?: CopilotLink
}

export interface CopilotAnswer {
  title: string
  body: string
  findings: DiagnosticFinding[]
  source: 'local-rules' | 'cloud-llm' | 'byo-api'
}

export interface AiProvider {
  id: AiSettings['provider']
  label: string
  status: string
  analyze(state: AppState): DiagnosticFinding[]
  ask(state: AppState, question: string): Promise<CopilotAnswer>
}

export interface CloudLlmRequest {
  endpoint: string
  model: string
  apiKey?: string
  prompt: string
  context: string
}

export interface CloudLlmResponse {
  text: string
}

/** Drop-in contract for a future hosted or BYO LLM. Beta uses the local rules engine. */
export interface CloudLlmClient {
  complete(request: CloudLlmRequest): Promise<CloudLlmResponse>
}

export function providerStatus(settings: AiSettings): string {
  if (settings.provider === 'cloud-llm') return 'Cloud LLM selected — endpoint not connected in beta'
  if (settings.provider === 'byo-api') return 'BYO API selected — key stays on this device when wired'
  return 'Local Rules Engine Active — Cloud LLM / BYO API Ready'
}
