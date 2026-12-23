import { jobRollup } from '../lib/calc'
import { money, num, pct } from '../lib/format'
import { useStore } from '../store/context'
import { BarChart, VarianceChart } from '../components/Charts'
import { Flag, Kpi, Panel, ScrollTable } from '../components/ui'

export function JobCosting() {
  const { state, job } = useStore()
  if (!job) return <div className="panel p-4">No active HeavyJob project. Push an estimate from Bid Summary.</div>
  const rollup = jobRollup(job, state.timecards)
  const approved = state.changeOrders
    .filter((row) => row.jobId === job.id && row.status === 'Approved')
    .reduce((sum, row) => sum + row.amount, 0)
  const cards = state.timecards.filter((row) => row.jobId === job.id)

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Job Costing Dashboard</h1>
        <p className="text-sm text-[#5c6b78]">
          {job.number} · {job.name}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Contract" value={money(job.contractValue)} hint={`Revised ${money(job.contractValue + approved)}`} />
        <Kpi label="% Complete" value={pct(rollup.pctComplete * 100)} hint="Earned value / budget" />
        <Kpi label="Actual Cost" value={money(rollup.actual)} hint={`${cards.length} timecards posted`} />
        <Kpi
          label="Projected CAC"
          value={money(rollup.projected)}
          tone={rollup.projected > rollup.budget * 1.03 ? 'bad' : rollup.projected > rollup.budget ? 'warn' : 'good'}
        />
        <Kpi
          label="Cost Variance"
          value={money(rollup.variance)}
          hint="Earned − actual"
          tone={rollup.variance < 0 ? 'bad' : 'good'}
        />
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Budget vs Actual vs Forecast">
          <BarChart
            keys={[
              { name: 'Budget', color: '#0b1c2c' },
              { name: 'Actual', color: '#e0a01a' },
              { name: 'Forecast', color: '#1f7a4d' },
            ]}
            rows={job.costCodes.map((code) => {
              const row = rollup.actuals.get(code.id)
              return {
                label: code.code,
                values: [code.budgetCost, row?.actualCost ?? 0, row?.projectedCost ?? code.budgetCost],
              }
            })}
          />
        </Panel>
        <Panel title="Cost Variance by Cost Code">
          <VarianceChart
            rows={job.costCodes.map((code) => ({
              label: `${code.code} ${code.description}`,
              variance: rollup.actuals.get(code.id)?.costVariance ?? 0,
            }))}
          />
        </Panel>
      </div>

      <Panel title="Cost Code Performance">
        <ScrollTable>
          <table className="data min-w-[1100px]">
            <thead>
              <tr>
                <th>Code</th>
                <th>Description</th>
                <th>Budget</th>
                <th>Actual</th>
                <th>% Comp</th>
                <th>Earned</th>
                <th>Est Prod</th>
                <th>Act Prod</th>
                <th>CAC</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {job.costCodes.map((code) => {
                const row = rollup.actuals.get(code.id)
                return (
                  <tr key={code.id}>
                    <td className="font-semibold">{code.code}</td>
                    <td>{code.description}</td>
                    <td className="tabular">{money(code.budgetCost)}</td>
                    <td className="tabular">{money(row?.actualCost ?? 0)}</td>
                    <td className="tabular">{pct((row?.pctComplete ?? 0) * 100)}</td>
                    <td className="tabular">{money(row?.earnedValue ?? 0)}</td>
                    <td className="tabular">
                      {num(code.budgetManhours > 0 ? code.budgetQty / code.budgetManhours : 0, 2)} {code.unit}/MH
                    </td>
                    <td className="tabular">
                      {num(row?.actualProdRate ?? 0, 2)} {code.unit}/MH
                    </td>
                    <td className="tabular">{money(row?.projectedCost ?? code.budgetCost)}</td>
                    <td>
                      <Flag flag={row?.flag ?? 'green'} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>
    </div>
  )
}
