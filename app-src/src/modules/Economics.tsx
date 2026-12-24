import { useMemo } from 'react'
import { Meter, Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { Button, PageHeader, Panel, ScrollTable, StatusPill } from '../components/ui'
import { meterVoice, pricing, routeTier, solveEconomics, spendStatus, usageEvent } from '../lib/economics'
import { money, num, pct } from '../lib/format'
import { loadTenant } from '../lib/platform'
import { usePlatform, useStore } from '../store/context'
import type { EconomicsInputs, UsageEvent } from '../typesOps'

const LEVEL = {
  ok: { label: 'Normal', tone: 'good', text: 'Every tier is available.' },
  soft: { label: 'Past the first alert', tone: 'warn', text: 'The account owner gets a notice. Nothing changes for crews.' },
  hard: { label: 'Close to the cap', tone: 'warn', text: 'Reasoning calls drop to the fast model.' },
  capped: { label: 'Cap reached', tone: 'bad', text: 'Everything runs on local rules until the period resets. Crews keep working.' },
} as const

export function Economics() {
  const { state, dispatch } = useStore()
  const { index, tenant } = usePlatform()
  const input = state.economics
  const result = useMemo(() => solveEconomics(input), [input])
  const spend = useMemo(() => spendStatus(state.usage, state.spendCaps), [state.usage, state.spendCaps])
  const set = (patch: Partial<EconomicsInputs>) => dispatch({ type: 'setEconomics', patch })
  const top = Math.max(1, ...result.lines.map((row) => row.monthly))
  const level = LEVEL[spend.level]
  const upside = result.grossMarginPct < 0
  const kinds = useMemo(() => {
    const groups = new Map<string, { label: string; calls: number; cost: number }>()
    for (const row of state.usage) {
      const key = `${row.kind}|${row.model}`
      const held = groups.get(key) ?? { label: row.model === 'rules' ? 'Local rules' : `${row.model}`, calls: 0, cost: 0 }
      groups.set(key, { ...held, calls: held.calls + (row.messages || 1), cost: held.cost + row.costUsd })
    }
    return [...groups.values()].sort((a, b) => b.cost - a.cost)
  }, [state.usage])
  const clients = useMemo(
    () =>
      index.tenants.map((meta) => {
        const data = meta.id === tenant.id ? state : loadTenant(meta.id)
        return { meta, model: solveEconomics(data.economics), spend: spendStatus(data.usage, data.spendCaps), seats: data.economics.seats }
      }),
    [index.tenants, tenant.id, state],
  )

  const burst = () => {
    // A stuck integration sending hundreds of notes, so the breaker can be watched without waiting a month.
    const events: UsageEvent[] = []
    let spent = spend
    for (let i = 0; i < 400 && spent.level !== 'capped'; i += 1) {
      const row = meterVoice('Site Boss', 12_000, 400_000, spent.level)
      if (routeTier('reasoning', spent.level) === 'reasoning') row.push(usageEvent({ kind: 'llm', harnessId: 'pm', role: 'Project Manager', provider: 'xai', model: pricing.llm.reasoning.model, inputTokens: 90_000, outputTokens: 24_000, costUsd: 0.324 }))
      events.push(...row)
      spent = spendStatus([...state.usage, ...events], state.spendCaps)
    }
    dispatch({ type: 'meter', events })
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Unit Economics" subtitle={`What ${tenant.name} costs to serve, and what to charge`} />
      <div data-testid="economics-stats">
        <StatBand>
          <Stat label="Gross margin" value={pct(result.grossMarginPct, 0)} hint={`${money(result.grossMargin)} a month`} tone={result.grossMarginPct >= 75 ? 'good' : result.grossMarginPct >= 50 ? 'warn' : 'bad'} />
          <Stat label="Cost to serve" value={money(result.total)} hint={`${money(result.variable, 2)} moves with use`} />
          <Stat label="Per seat" value={money(result.costPerSeat, 2)} hint={`charging ${money(input.seats ? input.priceMonthly / input.seats : 0, 2)}`} />
          <Stat label="Per voice minute" value={`$${result.costPerVoiceMinute.toFixed(4)}`} hint={`${num(result.voiceMinutes, 0)} minutes a month`} />
          <Stat label="Lowest safe price" value={money(result.floorPrice)} hint="for an 80% margin" />
        </StatBand>
      </div>
      {upside ? (
        <Notice tone="bad">
          <b>You lose {money(-result.grossMargin)} a month on this client.</b> Charge at least {money(result.floorPrice)}, or cut what drives the biggest bar below.
        </Notice>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Panel title="This client">
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <NumberInput slider label="Seats" value={input.seats} min={1} max={500} onChange={(seats) => set({ seats: Math.round(seats) })} />
            </div>
            <div className="col-span-2">
              <NumberInput slider label="Monthly price" unit="$" value={input.priceMonthly} min={250} max={40_000} step={50} onChange={(priceMonthly) => set({ priceMonthly })} />
            </div>
            <div className="col-span-2">
              <NumberInput slider label="Voice per person per day" unit="min" value={input.voiceMinPerSeatDay} min={0} max={60} onChange={(voiceMinPerSeatDay) => set({ voiceMinPerSeatDay })} />
            </div>
            <NumberInput label="Notes a day" unit="per seat" value={input.notesPerSeatDay} onChange={(notesPerSeatDay) => set({ notesPerSeatDay })} />
            <NumberInput label="Texts a day" unit="per seat" value={input.smsPerSeatDay} step={0.5} onChange={(smsPerSeatDay) => set({ smsPerSeatDay })} />
            <NumberInput label="Photos a day" unit="per seat" value={input.photosPerSeatDay} onChange={(photosPerSeatDay) => set({ photosPerSeatDay })} />
            <NumberInput label="Video a month" unit="min per seat" value={input.videoMinPerSeatMonth} onChange={(videoMinPerSeatMonth) => set({ videoMinPerSeatMonth })} />
            <NumberInput label="Claims a month" value={input.claimsPerMonth} onChange={(claimsPerMonth) => set({ claimsPerMonth })} />
            <NumberInput label="Keep evidence" unit="months" value={input.retentionMonths} min={1} max={120} onChange={(retentionMonths) => set({ retentionMonths })} />
            <NumberInput label="Hosting share" unit="$/mo" value={input.hostingMonthly} onChange={(hostingMonthly) => set({ hostingMonthly })} />
            <NumberInput label="Support share" unit="$/mo" value={input.supportMonthly} onChange={(supportMonthly) => set({ supportMonthly })} />
          </div>
          <h3 className="mb-2 mt-4 border-t border-line pt-3 text-sm font-bold text-navy">Where AI work goes</h3>
          <div className="space-y-3">
            <NumberInput slider label="Answered by rules" unit="%" value={input.rulesPct} max={100} onChange={(rulesPct) => set({ rulesPct: Math.min(100, rulesPct) })} />
            <NumberInput slider label="Of the rest, sent to reasoning" unit="%" value={input.reasoningPct} max={100} onChange={(reasoningPct) => set({ reasoningPct: Math.min(100, reasoningPct) })} />
            <NumberInput slider label="Prompt served from cache" unit="%" value={input.cachePct} max={95} onChange={(cachePct) => set({ cachePct: Math.min(95, cachePct) })} />
          </div>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel title="Monthly cost">
            <ul className="space-y-2.5" data-testid="cost-lines">
              {result.lines.map((row) => (
                <li key={row.id}>
                  <div className="flex items-baseline justify-between gap-2 text-sm">
                    <span>
                      <b>{row.label}</b> <span className="text-[13px] text-muted">{row.detail}</span>
                    </span>
                    <b className="tabular">{money(row.monthly, 2)}</b>
                  </div>
                  <Meter value={row.monthly / top} tone={row.id === 'hosting' || row.id === 'support' ? 'navy' : 'amber'} />
                </li>
              ))}
            </ul>
            <div className="mt-4 rounded-md bg-[#f4f7f9] p-3 text-sm">
              <b>Routing saves {money(result.routingSavings, 2)} a month on AI.</b> Sending every call to {pricing.llm.reasoning.model} with no rules and no cache would cost {money(result.naiveLlm, 2)}. Rules first, then {pricing.llm.fast.model}, then reasoning only for claims costs {money(result.routedLlm, 2)}.
            </div>
            <p className="mt-2 text-[13px] text-muted">At today’s prices, people time and text messages cost more than AI does. Watch video storage and support hours before you worry about tokens.</p>
          </Panel>

          <Panel title="Spend guard" actions={<StatusPill label={level.label} tone={level.tone} />}>
            <div className="grid gap-4 sm:grid-cols-2">
              <CapMeter label="Today" used={spend.today} cap={state.spendCaps.dailyUsd} share={spend.dailyPct} caps={state.spendCaps} />
              <CapMeter label="This month" used={spend.month} cap={state.spendCaps.monthlyUsd} share={spend.monthlyPct} caps={state.spendCaps} />
            </div>
            <p className="mt-3 text-sm" data-testid="cap-level">{level.text}</p>
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <NumberInput label="Daily cap" unit="$" value={state.spendCaps.dailyUsd} onChange={(dailyUsd) => dispatch({ type: 'setSpendCaps', caps: { ...state.spendCaps, dailyUsd } })} />
              <NumberInput label="Monthly cap" unit="$" value={state.spendCaps.monthlyUsd} onChange={(monthlyUsd) => dispatch({ type: 'setSpendCaps', caps: { ...state.spendCaps, monthlyUsd } })} />
              <NumberInput label="First alert" unit="%" value={state.spendCaps.softAlertPct} max={100} onChange={(softAlertPct) => dispatch({ type: 'setSpendCaps', caps: { ...state.spendCaps, softAlertPct } })} />
              <NumberInput label="Second alert" unit="%" value={state.spendCaps.hardAlertPct} max={100} onChange={(hardAlertPct) => dispatch({ type: 'setSpendCaps', caps: { ...state.spendCaps, hardAlertPct } })} />
            </div>
            <Button className="mt-3 min-h-10" onClick={burst} data-testid="burst">
              Simulate a runaway hour
            </Button>
            <div className="mt-4 border-t border-line pt-3">
              <h3 className="mb-1 text-[13px] font-bold text-navy">Metered so far</h3>
              <ul className="text-sm">
                {kinds.map((row) => (
                  <li key={row.label} className="flex justify-between gap-2 py-0.5">
                    <span>
                      {row.label} <span className="text-muted">{row.calls.toLocaleString('en-US')}</span>
                    </span>
                    <span className="tabular">{money(row.cost, 2)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[13px] text-muted">Priced as if the API were on. The demo itself spends nothing.</p>
            </div>
          </Panel>

          <Panel title="What the client gets back">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <NumberInput label="First project" unit="$" value={input.projectValue} step={50_000} onChange={(projectValue) => set({ projectValue })} />
              <NumberInput label="Saved on the job" unit="%" value={input.savingsPct} step={0.1} onChange={(savingsPct) => set({ savingsPct })} />
              <NumberInput label="Setup fee" unit="$" value={input.setupFee} step={100} onChange={(setupFee) => set({ setupFee })} />
            </div>
            <div className="tabular mt-3 grid gap-3 rounded-md bg-navy p-3 text-white sm:grid-cols-3" data-testid="roi">
              <div>
                <div className="text-[12px] text-[#a9bccd]">Saved on a 6-month job</div>
                <div className="text-xl font-bold">{money(result.clientSavings)}</div>
              </div>
              <div>
                <div className="text-[12px] text-[#a9bccd]">They pay you</div>
                <div className="text-xl font-bold">{money(result.firstProjectCost)}</div>
              </div>
              <div>
                <div className="text-[12px] text-[#a9bccd]">Return</div>
                <div className={`text-xl font-bold ${result.clientRoi >= 1 ? 'text-[#7fe0ac]' : 'text-[#ff9c8f]'}`}>
                  {result.clientRoi.toFixed(1)}x{Number.isFinite(result.paybackDays) ? `, setup paid back in ${Math.max(1, Math.round(result.paybackDays))} days` : ', does not pay back'}
                </div>
              </div>
            </div>
            <p className="mt-2 text-[13px] text-muted">The savings percent is a claim you have to prove. Use the booked savings from a pilot job before you put it in a proposal.</p>
          </Panel>
        </div>
      </div>

      <Panel title="All clients">
        <ScrollTable>
          <table className="data min-w-[760px]">
            <thead>
              <tr>
                <th>Client</th>
                <th className="!text-right">Seats</th>
                <th className="!text-right">Price</th>
                <th className="!text-right">Cost</th>
                <th className="!text-right">Margin</th>
                <th className="!text-right">Metered this month</th>
                <th>Guard</th>
              </tr>
            </thead>
            <tbody>
              {clients.map((row) => (
                <tr key={row.meta.id}>
                  <td className="font-semibold">{row.meta.name}</td>
                  <td className="tabular text-right">{row.seats}</td>
                  <td className="tabular text-right">{money(row.model.revenue)}</td>
                  <td className="tabular text-right">{money(row.model.total)}</td>
                  <td className={`tabular text-right font-semibold ${row.model.grossMarginPct >= 75 ? 'text-good' : row.model.grossMarginPct >= 50 ? 'text-warn' : 'text-bad'}`}>{pct(row.model.grossMarginPct, 0)}</td>
                  <td className="tabular text-right">{money(row.spend.month, 2)}</td>
                  <td>
                    <StatusPill label={LEVEL[row.spend.level].label} tone={LEVEL[row.spend.level].tone} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
        <p className="mt-2 text-[13px] text-muted">List prices checked {pricing.verifiedOn}. Storage price is an assumption. Call sizes are estimates until real traffic replaces them.</p>
      </Panel>
    </div>
  )
}

function CapMeter({ label, used, cap, share, caps }: { label: string; used: number; cap: number; share: number; caps: { softAlertPct: number; hardAlertPct: number } }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-sm">
        <b>{label}</b>
        <span className="tabular">
          {money(used, 2)} of {money(cap)}
        </span>
      </div>
      <div className="relative h-5 overflow-hidden rounded-sm bg-well">
        <div className={`h-full ${share >= 100 ? 'bg-bad' : share >= caps.softAlertPct ? 'bg-amber' : 'bg-good'}`} style={{ width: `${Math.min(100, share)}%` }} />
        {[caps.softAlertPct, caps.hardAlertPct].map((row, i) => (
          <span key={i} className="absolute inset-y-0 w-0.5 bg-navy" style={{ left: `${row}%` }} />
        ))}
      </div>
      <div className="tabular mt-0.5 text-[12px] text-muted">{pct(share, 0)}</div>
    </div>
  )
}
