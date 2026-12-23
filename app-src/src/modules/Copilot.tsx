import { CopilotPanel } from '../components/CopilotPanel'
import { PageHeader, Panel } from '../components/ui'
import type { RouteId } from '../types'

export function Copilot({
  onJump,
}: {
  onJump: (route: RouteId, extras?: { estimateId?: string; jobId?: string }) => void
}) {
  return (
    <div className="space-y-3">
      <PageHeader
        title="HeavyOps AI Copilot"
        subtitle="Live diagnostics over this workspace. No API key required — answers are computed from the bids, jobs, dispatch, fleet, and safety records in this browser."
      />
      <Panel title="Diagnostics & Q&A">
        <CopilotPanel onJump={onJump} />
      </Panel>
    </div>
  )
}
