import { estimateTotals, jobRollup, pmDue } from '../lib/calc'
import { money, pct } from '../lib/format'
import { bidPipeline, runDiagnostics } from '../services/diagnostics'
import { useStore } from '../store/context'
import { DonutChart, GroupedColumnChart, StackedHealthBar } from '../components/Charts'
import { EmptyState, Kpi, PageHeader, Panel } from '../components/ui'
import type { RouteId } from '../types'

export function Overview({ onRoute }: { onRoute: (route: RouteId) => void }) {
  const { state, dispatch } = useStore()
  const bidding = state.estimates.filter((row) => row.status === 'Bidding' || row.status === 'Submitted')
  const jobCards = state.jobs.map((job) => ({ job, rollup: jobRollup(job, state) }))
  const openWo = state.workOrders.filter((row) => row.status !== 'Closed').length
  const approvedCos = state.changeOrders.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + row.amount, 0)
  const downUnits = state.equipment.filter((row) => row.status === 'Down').length
  const findings = runDiagnostics(state)
  const pipeline = bidPipeline(state)
  const fleetLive = state.equipment.filter((row) => row.status !== 'Retired')
  const assigned = fleetLive.filter((row) => row.assignedJobId).length

  const costRows = state.jobs.flatMap((job) => {
    const rollup = jobRollup(job, state)
    return [
      {
        label: job.number.replace('JOB-', ''),
        values: [rollup.budget, rollup.actual, rollup.projected],
      },
    ]
  })

  return (
    <div className="space-y-4">
      <PageHeader
        title="Executive Dashboard"
        subtitle="Bid pipeline, job-cost variance, and fleet health from the live workspace."
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Active jobs" value={String(state.jobs.filter((row) => row.status === 'Active').length)} hint="HeavyJob cost control" />
        <Kpi label="Open estimates" value={String(bidding.length)} hint="HeavyBid pipeline" />
        <Kpi label="Approved PCOs" value={money(approvedCos)} hint="Rolled into revised contract" />
        <Kpi label="Open shop WOs" value={String(openWo)} hint={`${downUnits} units down`} tone={openWo || downUnits ? 'warn' : 'good'} />
      </div>

      {findings.length ? (
        <button
          type="button"
          onClick={() => onRoute('copilot')}
          className="flex w-full items-center justify-between rounded border border-[#e0a01a] bg-[#fff4d6] px-3 py-2 text-left"
        >
          <span className="text-sm text-[#1a1406]">
            Copilot flagged {findings.length} item{findings.length === 1 ? '' : 's'} across bids, jobs, dispatch, and fleet.
          </span>
          <span className="text-[12px] font-semibold">Open Copilot</span>
        </button>
      ) : null}

      <div className="grid gap-3 xl:grid-cols-3">
        <Panel title="Job Cost · Budget vs Actual vs Projected">
          <GroupedColumnChart
            keys={[
              { name: 'Budget', color: '#0b1c2c' },
              { name: 'Actual', color: '#e0a01a' },
              { name: 'Projected', color: '#1f7a4d' },
            ]}
            rows={costRows}
          />
        </Panel>
        <Panel title="Bid Pipeline">
          <DonutChart
            slices={pipeline}
            centerLabel="Estimates"
            centerValue={String(state.estimates.length)}
          />
        </Panel>
        <Panel title="Fleet Health / Utilization">
          <StackedHealthBar
            segments={[
              { label: 'Active', value: fleetLive.filter((row) => row.status === 'Active' && !pmDue(row)).length, color: '#1f7a4d' },
              { label: 'PM due', value: fleetLive.filter((row) => pmDue(row) || row.status === 'PM Due').length, color: '#e0a01a' },
              { label: 'Down', value: fleetLive.filter((row) => row.status === 'Down').length, color: '#b42318' },
              { label: 'Assigned to jobs', value: assigned, color: '#1b364d' },
            ]}
          />
        </Panel>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Active HeavyJob projects">
          {jobCards.length === 0 ? (
            <EmptyState title="No jobs yet" detail="Convert a won bid or create a job from Job Costing." />
          ) : (
            <div className="space-y-2">
              {jobCards.map(({ job, rollup }) => (
                <button
                  key={job.id}
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'selectJob', id: job.id })
                    onRoute('job-cost')
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded border border-[#d7d0c3] bg-white px-3 py-2 text-left hover:bg-[#fff4d6]"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{job.name}</div>
                    <div className="truncate text-[11px] text-[#5c6b78]">
                      {job.number} · {job.owner}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="tabular text-sm font-semibold">{pct(rollup.pctComplete * 100)}</div>
                    <div className="text-[11px] text-[#5c6b78]">{money(rollup.actual)} actual</div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="HeavyBid estimates">
          {state.estimates.length === 0 ? (
            <EmptyState title="No estimates yet" detail="Create a bid from Estimate Entry." />
          ) : (
            <div className="space-y-2">
              {state.estimates.map((estimate) => {
                const totals = estimateTotals(estimate)
                return (
                  <button
                    key={estimate.id}
                    type="button"
                    onClick={() => {
                      dispatch({ type: 'selectEstimate', id: estimate.id })
                      onRoute('bid-entry')
                    }}
                    className="flex w-full items-center justify-between gap-3 rounded border border-[#d7d0c3] bg-white px-3 py-2 text-left hover:bg-[#fff4d6]"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{estimate.name}</div>
                      <div className="truncate text-[11px] text-[#5c6b78]">
                        {estimate.number} · {estimate.status} · bid {estimate.bidDate}
                      </div>
                    </div>
                    <div className="tabular shrink-0 text-sm font-semibold">{money(totals.bidTotal)}</div>
                  </button>
                )
              })}
            </div>
          )}
        </Panel>
      </div>
    </div>
  )
}
