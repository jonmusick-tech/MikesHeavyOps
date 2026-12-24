import { Mic } from 'lucide-react'
import { useMemo } from 'react'
import { BriefingCard } from '../components/BriefingCard'
import { Notice, Stat, StatBand } from '../components/bits'
import { Button, PageHeader, Panel, ScrollTable, Select, StatusPill } from '../components/ui'
import { useUi } from '../components/uiContext'
import { money, pct, stamp } from '../lib/format'
import { forecastJob, SAVINGS_LABEL, savingsRollup } from '../lib/portfolio'
import { RISK_CATEGORIES } from '../lib/risk'
import { applyField, currentValues, decisionFor } from '../lib/voice/apply'
import { reporterOf } from '../lib/flags'
import { toast } from '../lib/toast'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { PcoStatus, RouteId } from '../types'
import type { DistilledField, SavingsModule, VoiceRecord } from '../typesOps'

const SAVINGS_ROUTE: Record<SavingsModule, RouteId> = { takt: 'takt', cutstock: 'cut-stock', weather: 'weather', crewload: 'crew-load', fleet: 'telemetry', risk: 'telemetry' }

export function Portfolio() {
  const { state, dispatch, can } = useStore()
  const { go, openVoice } = useUi()
  const { risks, forecast } = useOps()
  const jobs = useMemo(() => state.jobs.map((job) => forecastJob(state, job, risks)), [state, risks])
  const savings = useMemo(() => savingsRollup(state, forecast), [state, forecast])
  const sum = (pick: (row: (typeof jobs)[number]) => number) => jobs.reduce((total, row) => total + pick(row), 0)
  const contract = sum((row) => row.contract + row.approvedChanges)
  const profit = sum((row) => row.forecastProfit)
  const atRisk = sum((row) => row.atRisk)
  const identified = savings.reduce((total, row) => total + row.identified, 0)
  const booked = savings.reduce((total, row) => total + row.booked, 0)
  const unbilled = state.voiceLog.flatMap((record) => record.distilledFields.filter((field) => field.kind === 'change-order' && !decisionFor(record, field.id)).map((field) => ({ record, field })))
  const orders = state.changeOrders.filter((row) => row.status !== 'Approved' || row.voiceId)
  const showMargin = can('see.margin')

  const draftCo = (record: VoiceRecord, field: DistilledField) => {
    const values = currentValues(record, field)
    const result = applyField(state, record, field, values)
    if (typeof result === 'string') {
      toast(result, 'warn')
      return
    }
    if (!result.actions.every((action) => dispatch(action))) return
    dispatch({ type: 'decideVoice', recordId: record.id, decision: { at: new Date().toISOString(), by: reporterOf(state).name, fieldId: field.id, status: 'accepted', values, ref: result.ref } })
    toast(`${result.ref} drafted from the voice note.`)
  }

  if (!showMargin) return <Notice tone="warn">Margin is hidden for this role. An administrator can change that in Platform &amp; Tenants.</Notice>

  return (
    <div className="space-y-4">
      <PageHeader title="Portfolio & Margin" subtitle="Where profit stands, what threatens it, and what is waiting to be saved" />
      <div data-testid="portfolio-stats">
        <StatBand>
          <Stat label="Forecast profit" value={money(profit)} hint={`${pct(contract ? (profit / contract) * 100 : 0)} of ${money(contract)}`} tone={profit < sum((row) => row.bidProfit) ? 'warn' : 'good'} />
          <Stat label="Profit at risk" value={money(atRisk)} hint={`${risks.length} open risks, weighted by odds`} tone="bad" />
          <Stat label="Savings waiting" value={money(identified)} hint="found, not yet acted on" tone="warn" />
          <Stat label="Savings booked" value={money(booked)} hint={`${state.savings.length} decision${state.savings.length === 1 ? '' : 's'}`} tone="good" />
        </StatBand>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Panel title="Where the profit goes">
          <Waterfall
            steps={[
              { label: 'As bid', value: sum((row) => row.bidProfit), kind: 'total' },
              { label: 'Cost trend', value: profit - sum((row) => row.bidProfit), kind: 'delta' },
              { label: 'At risk', value: -atRisk, kind: 'delta' },
              { label: 'Unbilled COs', value: unbilled.reduce((total, row) => total + Number(row.field.values.amount), 0), kind: 'delta' },
              { label: 'Savings', value: identified + booked, kind: 'delta' },
              { label: 'If you act', value: 0, kind: 'total' },
            ]}
          />
          <p className="mt-2 text-[13px] text-muted">“Cost trend” projects unit costs to date over the remaining work. With little work in place it swings, so read it with percent complete.</p>
        </Panel>
        <Panel title="Profit-at-risk radar" actions={<Button onClick={() => go('risk')}>Open risk radar</Button>}>
          <Radar values={RISK_CATEGORIES.map((row) => ({ label: row.label, value: risks.filter((item) => item.category === row.id).reduce((total, item) => total + item.expected, 0) }))} />
        </Panel>
      </div>

      <Panel title="Jobs">
        <ScrollTable>
          <table className="data min-w-[980px]">
            <thead>
              <tr>
                <th>Job</th>
                <th className="!text-right">Contract</th>
                <th className="!text-right">Budget</th>
                <th className="!text-right">Spent</th>
                <th className="!text-right">EAC</th>
                <th className="!text-right">Done</th>
                <th className="!text-right">CPI</th>
                <th className="!text-right">SPI</th>
                <th className="!text-right">Forecast profit</th>
                <th className="!text-right">At risk</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((row) => (
                <tr key={row.job.id}>
                  <td>
                    <button type="button" className="text-left font-semibold text-navy underline" onClick={() => go('job-cost', { jobId: row.job.id })}>
                      {row.job.number}
                    </button>
                    <div className="text-[12px] text-muted">{row.job.name}</div>
                  </td>
                  <td className="tabular text-right">{money(row.contract + row.approvedChanges)}</td>
                  <td className="tabular text-right">{money(row.budget)}</td>
                  <td className="tabular text-right">{money(row.actual)}</td>
                  <td className="tabular text-right font-semibold">{money(row.eac)}</td>
                  <td className="tabular text-right">{pct(row.pctComplete * 100, 0)}</td>
                  <td className={`tabular text-right font-semibold ${row.cpi < 0.95 ? 'text-bad' : row.cpi < 1 ? 'text-warn' : 'text-good'}`}>{row.cpi.toFixed(2)}</td>
                  <td className={`tabular text-right font-semibold ${row.spi < 0.85 ? 'text-bad' : row.spi < 1 ? 'text-warn' : 'text-good'}`}>{row.spi.toFixed(2)}</td>
                  <td className="tabular text-right font-semibold">
                    {money(row.forecastProfit)}
                    <div className="text-[12px] font-normal text-muted">{money(row.bidProfit)} bid</div>
                  </td>
                  <td className="tabular text-right font-semibold text-bad">{money(row.atRisk)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
        <p className="mt-2 text-[13px] text-muted">CPI is earned over spent. SPI is earned over an S-curve plan. Profit is after the overhead, bond, and indirects carried in the bid.</p>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Change and delay claims">
          <ul className="space-y-3" data-testid="claims">
            {unbilled.map(({ record, field }) => (
              <li key={record.id + field.id} className="rounded-md border-2 border-bad bg-[#fff7f6] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-bold text-navy">{String(field.values.title)}</div>
                  <div className="tabular font-bold text-bad">{money(Number(currentValues(record, field).amount))} not billed</div>
                </div>
                <blockquote className="mt-1.5 border-l-2 border-amber pl-2 text-[13px]">“{record.rawTranscript.slice(0, 190)}…”</blockquote>
                <div className="mt-1 text-[12px] text-muted">
                  {record.authorName}, {stamp(record.timestampIso)}, {String(field.values.directedBy).toLowerCase()}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button tone="amber" className="min-h-10" onClick={() => draftCo(record, field)} data-testid="draft-co">
                    Draft the change order
                  </Button>
                  <Button className="min-h-10" onClick={() => openVoice({ recordId: record.id })}>
                    <Mic size={14} /> Open evidence
                  </Button>
                </div>
              </li>
            ))}
            {orders.map((order) => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line p-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold">
                    {order.number} {order.title}
                  </div>
                  <div className="text-[12px] text-muted">
                    {state.jobs.find((row) => row.id === order.jobId)?.number}
                    {order.voiceId ? (
                      <button type="button" className="ml-2 font-semibold text-navy underline" onClick={() => openVoice({ recordId: order.voiceId })}>
                        Voice evidence
                      </button>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular text-sm font-bold">{money(order.amount)}</span>
                  <Select value={order.status} onChange={(event) => dispatch({ type: 'setChangeStatus', id: order.id, status: event.target.value as PcoStatus })} className="!w-auto" aria-label={`${order.number} status`}>
                    <option>Draft</option>
                    <option>Submitted</option>
                    <option>Approved</option>
                  </Select>
                </div>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Savings by source">
          <ul className="space-y-2.5" data-testid="savings">
            {[...savings]
              .sort((a, b) => b.identified + b.booked - a.identified - a.booked)
              .map((row) => {
                const top = Math.max(1, ...savings.map((item) => item.identified + item.booked))
                return (
                  <li key={row.module}>
                    <button type="button" className="w-full text-left" onClick={() => go(SAVINGS_ROUTE[row.module])}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="font-semibold text-navy underline">{SAVINGS_LABEL[row.module]}</span>
                        <span className="tabular">
                          {row.booked ? <b className="text-good">{money(row.booked)} booked</b> : null}
                          {row.booked && row.identified ? ', ' : ''}
                          {row.identified ? `${money(row.identified)} waiting` : row.booked ? '' : 'Nothing waiting'}
                        </span>
                      </div>
                      <div className="mt-1 flex h-3 overflow-hidden rounded-sm bg-well">
                        <div className="bg-good" style={{ width: `${(row.booked / top) * 100}%` }} />
                        <div className="bg-amber" style={{ width: `${(row.identified / top) * 100}%` }} />
                      </div>
                    </button>
                  </li>
                )
              })}
          </ul>
          {state.savings.length ? (
            <div className="mt-3 border-t border-line pt-2">
              {state.savings.slice(-4).map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-2 py-1 text-[13px]">
                  <span className="min-w-0">
                    <StatusPill label="Booked" tone="good" /> {row.title}
                  </span>
                  <span className="tabular font-semibold">{money(row.amount)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </Panel>
      </div>
      <BriefingCard harnessId="pm" />
    </div>
  )
}

function Waterfall({ steps }: { steps: { label: string; value: number; kind: 'total' | 'delta' }[] }) {
  const bars = steps.reduce<{ label: string; kind: 'total' | 'delta'; from: number; to: number; shown: number }[]>((list, step) => {
    const run = list[list.length - 1]?.to ?? 0
    if (step.kind === 'total') {
      const to = step.value || run
      return [...list, { label: step.label, kind: step.kind, from: 0, to, shown: to }]
    }
    return [...list, { label: step.label, kind: step.kind, from: run, to: run + step.value, shown: step.value }]
  }, [])
  const top = Math.max(1, ...bars.flatMap((bar) => [bar.from, bar.to]))
  const low = Math.min(0, ...bars.flatMap((bar) => [bar.from, bar.to]))
  const H = 190
  const y = (value: number) => 22 + ((top - value) / (top - low || 1)) * (H - 44)
  const W = 92
  return (
    <div className="scroll-x">
      <svg viewBox={`0 0 ${steps.length * W} ${H + 8}`} className="h-auto w-full min-w-[480px]" role="img" aria-label="Profit from bid to forecast">
        <line x1={0} x2={steps.length * W} y1={y(0)} y2={y(0)} stroke="#aeb9c4" />
        {bars.map((bar, i) => {
          const fill = bar.kind === 'total' ? '#0b1c2c' : bar.shown >= 0 ? '#1f7a4d' : '#b42318'
          const yTop = Math.min(y(bar.from), y(bar.to))
          return (
            <g key={bar.label}>
              <rect x={i * W + 14} y={yTop} width={W - 28} height={Math.max(2, Math.abs(y(bar.from) - y(bar.to)))} fill={fill} rx="2" />
              {i < bars.length - 1 ? <line x1={(i + 1) * W - 14} x2={(i + 1) * W + 14} y1={y(bar.to)} y2={y(bar.to)} stroke="#526170" strokeDasharray="3 2" /> : null}
              <text x={i * W + W / 2} y={yTop - 6} textAnchor="middle" fontSize="12" fontWeight="700" fill={fill}>
                {bar.kind === 'delta' && bar.shown > 0 ? '+' : ''}
                {money(bar.shown)}
              </text>
              <text x={i * W + W / 2} y={H + 2} textAnchor="middle" fontSize="12" fill="#1c2834">
                {bar.label}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function Radar({ values }: { values: { label: string; value: number }[] }) {
  const top = Math.max(1, ...values.map((row) => row.value))
  const R = 92
  const cx = 190
  const cy = 128
  const point = (i: number, r: number) => {
    const angle = (i / values.length) * Math.PI * 2 - Math.PI / 2
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r] as const
  }
  const shape = values.map((row, i) => point(i, Math.max(6, Math.sqrt(row.value / top) * R)).join(',')).join(' ')
  return (
    <svg viewBox="0 0 380 260" className="mx-auto h-auto w-full max-w-[460px]" role="img" aria-label="Dollars at risk by category">
      {[0.33, 0.66, 1].map((ring) => (
        <polygon key={ring} points={values.map((_, i) => point(i, ring * R).join(',')).join(' ')} fill="none" stroke="#cbd3db" />
      ))}
      {values.map((row, i) => {
        const [x, y] = point(i, R)
        const [lx, ly] = point(i, R + 14)
        return (
          <g key={row.label}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke="#e4e9ee" />
            <text x={lx} y={ly} textAnchor={Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end'} fontSize="10.5" fill="#1c2834">
              {row.label}
            </text>
            <text x={lx} y={ly + 12} textAnchor={Math.abs(lx - cx) < 12 ? 'middle' : lx > cx ? 'start' : 'end'} fontSize="10.5" fontWeight="700" fill={row.value > top * 0.6 ? '#b42318' : '#526170'}>
              {money(row.value)}
            </text>
          </g>
        )
      })}
      <polygon points={shape} fill="#b4231833" stroke="#b42318" strokeWidth="2" />
    </svg>
  )
}
