import { bidItemTotals, estimateTotals } from '../lib/calc'
import { money, moneyExact, num, parseNum, pct } from '../lib/format'
import { useStore } from '../store/context'
import { Button, Field, Kpi, Panel, ScrollTable, TextInput } from '../components/ui'
import type { RouteId } from '../types'

export function BidSummary({ onRoute }: { onRoute: (route: RouteId) => void }) {
  const { dispatch, estimate } = useStore()
  const totals = estimateTotals(estimate)
  const spread = [...estimate.competitors]
    .map((row) => (row.name.includes('this bid') ? { ...row, amount: totals.bidTotal } : row))
    .sort((a, b) => a.amount - b.amount)
  const rank = spread.findIndex((row) => row.name.includes('this bid')) + 1

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Bid Summary & Markup</h1>
          <p className="text-sm text-[#5c6b78]">
            {estimate.number} · {estimate.name}
          </p>
        </div>
        <Button
          tone="amber"
          onClick={() => {
            dispatch({ type: 'pushEstimate', estimateId: estimate.id })
            onRoute('job-cost')
          }}
        >
          Push Estimate to HeavyJob
        </Button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Direct Cost" value={money(totals.direct)} />
        <Kpi label="Indirects" value={money(totals.indirects)} />
        <Kpi label="Markup" value={money(totals.markup)} hint={`Bond ${pct(estimate.bondPct)} · OH ${pct(estimate.overheadPct)} · Profit ${pct(estimate.profitPct)}`} />
        <Kpi label="Bid Total" value={money(totals.bidTotal)} hint={`Spread rank ${rank} of ${spread.length}`} />
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Panel title="Direct Cost Breakdown">
          <ScrollTable>
            <table className="data">
              <tbody>
                <CostRow label="Labor" value={totals.labor} />
                <CostRow label="Burden" value={totals.burden} />
                <CostRow label="Equipment Ownership" value={totals.equipOwn} />
                <CostRow label="Equipment Operating" value={totals.equipOp} />
                <CostRow label="Permanent Material" value={totals.permMat} />
                <CostRow label="Construction Material" value={totals.constMat} />
                <CostRow label="Subcontract" value={totals.subcontract} />
                <CostRow label="Trucking" value={totals.trucking} />
                <CostRow label="Manhours" value={totals.manhours} hours />
              </tbody>
            </table>
          </ScrollTable>
        </Panel>

        <Panel title="Markup / Pricing">
          <div className="space-y-3">
            <Slider
              label="Bond %"
              value={estimate.bondPct}
              onChange={(bondPct) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { bondPct } })}
            />
            <Slider
              label="Overhead %"
              value={estimate.overheadPct}
              onChange={(overheadPct) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { overheadPct } })}
            />
            <Slider
              label="Profit %"
              value={estimate.profitPct}
              onChange={(profitPct) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { profitPct } })}
            />
            <Field label="Indirects $">
              <TextInput
                className="tabular"
                value={estimate.indirects}
                onChange={(e) => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { indirects: parseNum(e.target.value) } })}
              />
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button
                tone={estimate.balanced ? 'navy' : 'ghost'}
                onClick={() => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { balanced: true } })}
              >
                Balanced Bid
              </Button>
              <Button
                tone={!estimate.balanced ? 'navy' : 'ghost'}
                onClick={() => dispatch({ type: 'updateEstimate', id: estimate.id, patch: { balanced: false } })}
              >
                Unbalanced Bid
              </Button>
            </div>
            <p className="text-[12px] text-[#5c6b78]">
              Balanced pricing spreads markup evenly across biditems. Unbalanced mode lets you override unit bid prices in the pricing
              grid — useful for front-loading mobilization or protecting production items.
            </p>
          </div>
        </Panel>
      </div>

      <Panel title="Biditem Pricing">
        <ScrollTable>
          <table className="data min-w-[860px]">
            <thead>
              <tr>
                <th>Item</th>
                <th>Description</th>
                <th>Qty</th>
                <th>Unit</th>
                <th>Direct</th>
                <th>Unit Direct</th>
                <th>Unit Bid</th>
                <th>Bid Price</th>
              </tr>
            </thead>
            <tbody>
              {estimate.bidItems.map((item) => {
                const row = bidItemTotals(estimate, item)
                return (
                  <tr key={item.id}>
                    <td className="font-semibold">{item.number}</td>
                    <td>{item.description}</td>
                    <td className="tabular">{num(item.quantity, 1)}</td>
                    <td>{item.unit}</td>
                    <td className="tabular">{money(row.direct)}</td>
                    <td className="tabular">{moneyExact(row.unitDirect)}</td>
                    <td>
                      {estimate.balanced ? (
                        <span className="tabular">{moneyExact(row.unitBid)}</span>
                      ) : (
                        <TextInput
                          className="tabular w-32"
                          value={item.unbalancedUnitPrice ?? Number(row.unitBid.toFixed(2))}
                          onChange={(e) =>
                            dispatch({
                              type: 'updateBidItem',
                              estimateId: estimate.id,
                              bidItemId: item.id,
                              patch: { unbalancedUnitPrice: parseNum(e.target.value) },
                            })
                          }
                        />
                      )}
                    </td>
                    <td className="tabular font-semibold">{money(row.bidPrice)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>

      <Panel title="Bid Spread / Competitor Comparison">
        <ScrollTable>
          <table className="data">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Contractor</th>
                <th>Amount</th>
                <th>vs Low</th>
              </tr>
            </thead>
            <tbody>
              {spread.map((row, index) => (
                <tr key={row.name} className={row.name.includes('this bid') ? 'bg-[#fff4d6]' : ''}>
                  <td>{index + 1}</td>
                  <td className="font-semibold">{row.name}</td>
                  <td className="tabular">{money(row.amount)}</td>
                  <td className="tabular">{index === 0 ? 'Low bid' : money(row.amount - spread[0].amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>
    </div>
  )
}

function CostRow({ label, value, hours }: { label: string; value: number; hours?: boolean }) {
  return (
    <tr>
      <td>{label}</td>
      <td className="tabular text-right font-semibold">{hours ? num(value, 1) : moneyExact(value)}</td>
    </tr>
  )
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <label className="block">
      <div className="mb-1 flex justify-between text-[11px] font-semibold uppercase tracking-wide text-[#5c6b78]">
        <span>{label}</span>
        <span className="tabular">{pct(value)}</span>
      </div>
      <input
        type="range"
        min={0}
        max={20}
        step={0.1}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-[#e0a01a]"
      />
    </label>
  )
}
