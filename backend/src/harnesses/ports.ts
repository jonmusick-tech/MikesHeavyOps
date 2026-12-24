import type { Briefing, HarnessId, ModelTier } from '../shared/typesOps'

/**
 * Everything AI output can reach. Code in harnesses/ and adapters/ is handed this object and plain data. It never gets a
 * database handle, so it has no way to name workspace_records.
 *
 * Three things hold that line:
 *  1. test/containment.test.ts walks the imports of harnesses/ and adapters/ and fails on db/, workspace/, or routes/.
 *  2. The store (db/proposals.ts) runs as heavyops_ai, a database role with INSERT on ai_proposals and briefings and nothing else.
 *  3. A proposal becomes a record only when a signed-in person sends it through /v1/workspace/changes, under their own role.
 */
export interface ProposalStore {
  saveProposal(row: { kind: 'voice' | 'briefing'; harnessId: string; harnessVersion: string; engine: ModelTier; degraded: boolean; inputSha256: string; output: unknown; requestedBy: string }): Promise<void>
  /** Null when this scheduled slot already has a briefing. */
  saveBriefing(row: Omit<Briefing, 'id' | 'at'> & { audience: string; periodKey: string | null }): Promise<Briefing | null>
}

export const HARNESS_IDS: HarnessId[] = ['worker', 'site-boss', 'super', 'pm', 'admin']
