import { estimateTotals, jobRollup } from '../lib/calc'
import { money, pct } from '../lib/format'
import { useStore } from '../store/context'
import { Kpi, Panel } from '../components/ui'
import type { RouteId } from '../types'

export function Overview({ onRoute }: { onRoute: (route: RouteId) => void }) {
  const { state } = useStore()
  const bidding = state.estimates.filter((row) => row.status === 'Bidding' || row.status === 'Submitted')
  const jobCards = state.jobs.map((job) => ({ job, rollup: jobRollup(job, state.timecards) }))
  const openWo = state.workOrders.filter((row) => row.status !== 'Complete').length
  const approvedCos = state.changeOrders.filter((row) => row.status === 'Approved').reduce((sum, row) => sum + row.amount, 0)

  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Operations Overview</h1>
        <p className="text-sm text-[#5c6b78]">
          Bid, build, and cost Arizona heavy-civil work from one suite. Push a HeavyBid estimate into HeavyJob, then watch
          foreman timecards move the job-cost dashboard.
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Active jobs" value={String(state.jobs.length)} hint="HeavyJob cost control" />
        <Kpi label="Open estimates" value={String(bidding.length)} hint="HeavyBid pipeline" />
        <Kpi label="Approved PCOs" value={money(approvedCos)} hint="Rolled into revised contract" />
        <Kpi label="Open shop WOs" value={String(openWo)} hint="Equipment360" tone={openWo ? 'warn' : 'good'} />
      </div>
      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Active HeavyJob projects">
          <div className="space-y-2">
            {jobCards.map(({ job, rollup }) => (
              <button
                key={job.id}
                type="button"
                onClick={() => onRoute('job-cost')}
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
        </Panel>
        <Panel title="HeavyBid estimates">
          <div className="space-y-2">
            {state.estimates.map((estimate) => {
              const totals = estimateTotals(estimate)
              return (
                <button
                  key={estimate.id}
                  type="button"
                  onClick={() => onRoute('bid-entry')}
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
        </Panel>
      </div>
    </div>
  )
}
