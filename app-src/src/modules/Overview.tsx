import { estimateTotals, jobRollup } from '../lib/calc'
import { money, pct } from '../lib/format'
import { useStore } from '../store/context'
import { EmptyState, Kpi, Panel } from '../components/ui'
import type { RouteId } from '../types'

export function Overview({ onRoute }: { onRoute: (route: RouteId) => void }) {
  const { state, dispatch } = useStore()
  const bidding = state.estimates.filter((row) => row.status === 'Bidding' || row.status === 'Submitted')
  const jobCards = state.jobs.map((job) => ({ job, rollup: jobRollup(job, state) }))
  const openWo = state.workOrders.filter((row) => row.status !== 'Closed').length
  const approvedCos = state.changeOrders.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + row.amount, 0)
  const downUnits = state.equipment.filter((row) => row.status === 'Down').length

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Operations Overview</h1>
        <p className="text-sm text-[#5c6b78]">
          Bid, build, and cost heavy-civil work from one suite. Convert a won HeavyBid estimate into HeavyJob, then post
          foreman timecards to move the job-cost dashboard.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Active jobs" value={String(state.jobs.filter((row) => row.status === 'Active').length)} hint="HeavyJob cost control" />
        <Kpi label="Open estimates" value={String(bidding.length)} hint="HeavyBid pipeline" />
        <Kpi label="Approved PCOs" value={money(approvedCos)} hint="Rolled into revised contract" />
        <Kpi label="Open shop WOs" value={String(openWo)} hint={`${downUnits} units down`} tone={openWo || downUnits ? 'warn' : 'good'} />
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
                  className="flex w-full items-center justify-between rounded border border-[#d7d0c3] bg-white px-3 py-2 text-left"
                >
                  <div>
                    <div className="text-sm font-semibold">{job.name}</div>
                    <div className="text-[11px] text-[#5c6b78]">
                      {job.number} · {job.owner}
                    </div>
                  </div>
                  <div className="text-right">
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
                    className="flex w-full items-center justify-between rounded border border-[#d7d0c3] bg-white px-3 py-2 text-left"
                  >
                    <div>
                      <div className="text-sm font-semibold">{estimate.name}</div>
                      <div className="text-[11px] text-[#5c6b78]">
                        {estimate.number} · {estimate.status} · bid {estimate.bidDate}
                      </div>
                    </div>
                    <div className="tabular text-sm font-semibold">{money(totals.bidTotal)}</div>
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
