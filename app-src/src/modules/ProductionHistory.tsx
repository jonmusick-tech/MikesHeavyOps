import { useState } from 'react'
import { jobActuals } from '../lib/calc'
import { money, num, pct } from '../lib/format'
import { useStore } from '../store/context'
import { EmptyState, Flag, Kpi, Panel, ScrollTable } from '../components/ui'

export function ProductionHistory() {
  const { state, job } = useStore()
  const [codeId, setCodeId] = useState(job?.costCodes[0]?.id ?? '')
  if (!job) return <EmptyState title="No job selected" detail="Select a HeavyJob project to review production history." />
  const code = job.costCodes.find((row) => row.id === codeId) ?? job.costCodes[0]
  const actuals = jobActuals(job, state)
  const row = code ? actuals.get(code.id) : undefined
  const history = state.timecards
    .filter((card) => card.jobId === job.id)
    .flatMap((card) => card.lines.filter((line) => line.costCodeId === code?.id).map((line) => ({ card, line })))

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Production History</h1>
        <p className="text-sm text-[#526170]">Compare the HeavyBid estimated crew and production rate against actual foreman time cards.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {job.costCodes.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setCodeId(item.id)}
            className={`rounded border px-2 py-1 text-[12px] ${
              item.id === code?.id ? 'border-[#0b1c2c] bg-[#0b1c2c] text-white' : 'border-[#cbd3db] bg-white'
            }`}
          >
            {item.code} {item.description}
          </button>
        ))}
      </div>
      {code && row ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Kpi
              label="Estimated Crew"
              value={code.estCrew || '—'}
              hint={`${num(code.budgetManhours > 0 ? code.budgetQty / code.budgetManhours : 0, 2)} ${code.unit}/MH planned`}
            />
            <Kpi label="Actual Production" value={`${num(row.actualProdRate, 2)} ${code.unit}/MH`} />
            <Kpi label="Qty Installed" value={`${num(row.qtyInstalled, 1)} / ${num(code.budgetQty, 1)} ${code.unit}`} hint={pct(row.pctComplete * 100)} />
            <Kpi label="Cost to Date" value={money(row.actualCost)} hint={`Budget ${money(code.budgetCost)}`} />
          </div>
          <Panel title={`${code.code} ${code.description}`} actions={<Flag flag={row.flag} />}>
            <div className="mb-3 grid gap-2 text-sm sm:grid-cols-3">
              <div>
                <div className="text-[11px] uppercase text-[#526170]">HeavyBid estimate</div>
                <div>
                  Crew {code.estCrew} · {num(code.budgetManhours, 1)} MH · {money(code.budgetCost)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#526170]">Field actuals</div>
                <div>
                  {num(row.laborHrs, 1)} MH · {num(row.equipHrs, 1)} EH · {money(row.actualCost)}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-[#526170]">Projected at completion</div>
                <div>{money(row.projectedCost)}</div>
              </div>
            </div>
            <ScrollTable>
              <table className="data min-w-[760px]">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Foreman</th>
                    <th>Diary</th>
                    <th>MH</th>
                    <th>EH</th>
                    <th>Qty</th>
                    <th>Day Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {history.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-sm text-[#526170]">
                        No posted time-card lines for this cost code yet.
                      </td>
                    </tr>
                  ) : null}
                  {history.map(({ card, line }) => {
                    const mh = line.regularHrs + line.otHrs + line.dtHrs
                    return (
                      <tr key={`${card.id}-${line.id}`}>
                        <td>{card.date}</td>
                        <td>{card.foreman}</td>
                        <td>{card.diary}</td>
                        <td className="tabular">{num(mh, 1)}</td>
                        <td className="tabular">{num(line.equipHrs, 1)}</td>
                        <td className="tabular">
                          {num(line.qtyInstalled, 1)} {code.unit}
                        </td>
                        <td className="tabular">{mh > 0 ? num(line.qtyInstalled / mh, 2) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </ScrollTable>
          </Panel>
        </>
      ) : (
        <EmptyState title="No cost codes" detail="Add cost codes on the Job Costing screen." />
      )}
    </div>
  )
}
