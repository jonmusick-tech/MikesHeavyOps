import type { AppState } from '../types'
import type { AiProvider, CopilotAnswer, DiagnosticFinding } from './aiProvider'
import { answerQuestion, runDiagnostics } from './diagnostics'

export const localRulesProvider: AiProvider = {
  id: 'local-rules',
  label: 'Local Rules Engine',
  status: 'Local Rules Engine Active — Cloud LLM / BYO API Ready',
  analyze(state: AppState): DiagnosticFinding[] {
    return runDiagnostics(state)
  },
  async ask(state: AppState, question: string): Promise<CopilotAnswer> {
    return answerQuestion(state, question)
  },
}

export function getActiveProvider(): AiProvider {
  return localRulesProvider
}
