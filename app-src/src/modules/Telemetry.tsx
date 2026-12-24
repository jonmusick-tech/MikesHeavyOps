import { Lock } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { BankButton } from '../components/BankButton'
import { Meter, Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { Button, PageHeader, Panel, ScrollTable, StatusPill } from '../components/ui'
import { useUi } from '../components/uiContext'
import { money, num, pct, shortDate } from '../lib/format'
import { lockState, solveFleet, ticketGap } from '../lib/opt/fleet'
import { savingsKey } from '../lib/portfolio'
import { toast } from '../lib/toast'
import { adapters } from '../services/adapters'
import { ZONES } from '../services/adapters/local'
import { useStore } from '../store/context'

const DOT = { working: '#1f7a4d', idle: '#e0a01a', off: '#6f8498' }

export function Telemetry() {
  const { state, dispatch, can } = useStore()
  const { go } = useUi()
  const [now, setNow] = useState(() => new Date())
  const [picked, setPicked] = useState('')
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const snapshot = useMemo(() => adapters.gps.latest(state.equipment, state.jobs, now), [state.equipment, state.jobs, now])
  const input = state.optimizer.fleet
  const result = useMemo(() => solveFleet(snapshot, state.equipment, input), [snapshot, state.equipment, input])
  const locks = state.equipment.filter((row) => row.status !== 'Retired').map((unit) => ({ unit, lock: lockState(unit, state.workOrders) }))
  const stopped = locks.filter((row) => row.lock.state === 'locked')
  const soon = locks.filter((row) => row.lock.state === 'watch')
  const gaps = state.haulTickets.map((ticket) => ({ ticket, gap: ticketGap(ticket) }))
  const owed = gaps.filter((row) => row.gap.flagged && row.ticket.status === 'open').reduce((sum, row) => sum + row.gap.dollars, 0)
  const showCost = can('see.cost')

  return (
    <div className="space-y-4">
      <PageHeader title="Fleet GPS & Yard" subtitle="Machines only. This screen never shows where a person is" />
      <Notice tone="warn">
        <b>Simulated demo telemetry.</b> Positions and hours are generated from each unit number. Samsara, Geotab, or Motive plug into the same adapter.
      </Notice>
      <StatBand>
        <Stat label="Working time" value={pct(result.utilization * 100, 0)} hint="of a 50-hour week" />
        <Stat label="Engine time spent idling" value={pct(result.idlePct * 100, 0)} hint={`target ${input.idleTargetPct}%`} tone={result.idlePct * 100 > input.idleTargetPct ? 'bad' : 'good'} />
        {showCost ? <Stat label="Idle leak" value={`${money(result.monthly)}/mo`} hint={`${money(result.weekly)} a week in fuel and wear`} tone="bad" /> : null}
        <Stat label="Tagged out" value={String(stopped.length)} hint={stopped.map((row) => row.unit.code).join(', ') || 'None'} tone={stopped.length ? 'bad' : 'good'} />
        {showCost ? <Stat label="Overbilled haul" value={money(owed)} hint="scale tickets do not match" tone={owed ? 'warn' : 'good'} /> : null}
      </StatBand>

      <Panel title="Map">
        <div className="scroll-x">
          <svg viewBox="0 0 1000 420" className="h-auto w-full min-w-[640px] rounded bg-[#dfe7ec]" role="img" aria-label="Schematic map of the yard and jobsites with machine positions" data-testid="fleet-map">
            <path d="M-20 210 C 200 170 330 260 520 210 S 860 150 1020 190" fill="none" stroke="#fff" strokeWidth="26" />
            <path d="M-20 210 C 200 170 330 260 520 210 S 860 150 1020 190" fill="none" stroke="#6f8498" strokeWidth="3" strokeDasharray="18 12" />
            <path d="M360 120 L 400 225 M720 290 L 700 178 M120 318 L 150 192" stroke="#fff" strokeWidth="12" fill="none" />
            <path d="M560 -10 C 600 120 480 300 540 440" fill="none" stroke="#a9cfe4" strokeWidth="14" />
            <text x={30} y={182} fontSize="13" fontWeight="700" fill="#526170" transform="rotate(-6 30 182)">
              Main corridor
            </text>
            {[{ label: 'Yard', number: '' }, ...state.jobs.slice(0, 3).map((job) => ({ label: job.number, number: job.name }))].map((zone, i) => (
              <g key={zone.label}>
                <ellipse cx={ZONES[i].x} cy={ZONES[i].y} rx={104} ry={66} fill="#fff" fillOpacity="0.55" stroke="#0b1c2c" strokeWidth="2" strokeDasharray="7 5" />
                <text x={ZONES[i].x} y={ZONES[i].y - 72} textAnchor="middle" fontSize="15" fontWeight="700" fill="#0b1c2c">
                  {zone.label}
                </text>
              </g>
            ))}
            {snapshot.units.map((unit) => (
              <g key={unit.equipmentId} role="button" tabIndex={0} aria-label={`${unit.code}, ${unit.activity}`} onClick={() => setPicked(unit.equipmentId)} onKeyDown={(event) => event.key === 'Enter' && setPicked(unit.equipmentId)} style={{ cursor: 'pointer' }}>
                <circle cx={unit.x} cy={unit.y} r={picked === unit.equipmentId ? 12 : 9} fill={state.equipment.find((row) => row.id === unit.equipmentId)?.status === 'Down' ? '#b42318' : DOT[unit.activity]} stroke="#fff" strokeWidth="3" />
                <text x={unit.x + 13} y={unit.y + 4} fontSize="12" fontWeight="700" fill="#0b1c2c" stroke="#fff" strokeWidth="3" paintOrder="stroke">
                  {unit.code}
                </text>
              </g>
            ))}
          </svg>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
          {[
            ['Working', DOT.working],
            ['Idling', DOT.idle],
            ['Off', DOT.off],
            ['Tagged out', '#b42318'],
          ].map(([label, fill]) => (
            <span key={label} className="inline-flex items-center gap-1.5">
              <span className="h-3 w-3 rounded-full" style={{ background: fill }} /> {label}
            </span>
          ))}
          <span className="text-muted">Schematic, not to scale.</span>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Panel title="Idle leak by machine">
          <div className="mb-3 grid max-w-md grid-cols-2 gap-3">
            <NumberInput label="Diesel" unit="$/gal" value={input.dieselPrice} step={0.05} onChange={(dieselPrice) => dispatch({ type: 'setOptimizer', patch: { fleet: { ...input, dieselPrice } } })} />
            <NumberInput label="Idle target" unit="%" value={input.idleTargetPct} max={60} onChange={(idleTargetPct) => dispatch({ type: 'setOptimizer', patch: { fleet: { ...input, idleTargetPct } } })} />
          </div>
          <ScrollTable>
            <table className="data min-w-[560px]">
              <thead>
                <tr>
                  <th>Unit</th>
                  <th>Working</th>
                  <th>Idle</th>
                  <th className="!text-right">Engine hrs</th>
                  {showCost ? <th className="!text-right">Leak / week</th> : null}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.unit.equipmentId} className={picked === row.unit.equipmentId ? 'bg-[#fff8e1]' : ''}>
                    <td className="font-semibold">
                      {row.unit.code} <span className="font-normal text-muted">{row.unit.zone}</span>
                    </td>
                    <td className="w-32">
                      <Meter value={row.utilization} tone="good" />
                    </td>
                    <td className={`tabular ${row.idlePct * 100 > input.idleTargetPct ? 'font-semibold text-bad' : ''}`}>{pct(row.idlePct * 100, 0)}</td>
                    <td className="tabular text-right">{num(row.unit.engineHours, 1)}</td>
                    {showCost ? <td className="tabular text-right font-semibold">{money(row.weekly)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
          {can('page.optimizers') ? (
            <div className="mt-3">
              <BankButton module="fleet" savingsKey={savingsKey.fleet()} jobId={state.jobs[0]?.id ?? ''} title={`Idle target of ${input.idleTargetPct}% for the month`} amount={result.monthly} detail="Auto-shutdown and a daily idle report" label="Set the target and book it" />
            </div>
          ) : null}
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel title="Cannot leave the yard">
            {stopped.length === 0 ? <p className="text-sm text-good">Everything is clear to run.</p> : null}
            <ul className="space-y-2">
              {stopped.map(({ unit, lock }) => (
                <li key={unit.id} className="flex items-start gap-2 rounded bg-[#fdecea] p-2 text-sm">
                  <Lock size={16} className="mt-0.5 shrink-0 text-bad" />
                  <span>
                    <b>{unit.code}</b> {lock.reason}. Dispatch is blocked until the work order closes.
                  </span>
                </li>
              ))}
            </ul>
            {soon.length ? (
              <ul className="mt-2 space-y-1 text-[13px]">
                {soon.map(({ unit, lock }) => (
                  <li key={unit.id}>
                    <b>{unit.code}</b> {lock.reason}
                  </li>
                ))}
              </ul>
            ) : null}
            <Button className="mt-3" onClick={() => go('fleet')}>
              Open work orders
            </Button>
          </Panel>
          <Panel title="Machines on site this morning">
            <ul className="divide-y divide-line text-[13px]">
              {snapshot.events.slice(0, 7).map((row) => (
                <li key={row.id} className="flex justify-between gap-2 py-1.5">
                  <span>
                    <b>{row.code}</b> reached {row.zone}
                  </span>
                  <span className={`tabular ${row.lateMin > 10 ? 'font-semibold text-bad' : 'text-muted'}`}>
                    {new Date(row.at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                    {row.lateMin > 0 ? `, ${row.lateMin} min late` : ', on time'}
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {showCost ? (
        <Panel title="Haul tickets against the scale">
          <ScrollTable>
            <table className="data min-w-[820px]" data-testid="tickets">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Supplier</th>
                  <th>Material</th>
                  <th className="!text-right">Loads billed / scaled</th>
                  <th className="!text-right">Tons billed / scaled</th>
                  <th className="!text-right">Over</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {gaps.map(({ ticket, gap }) => (
                  <tr key={ticket.id}>
                    <td>{shortDate(ticket.date)}</td>
                    <td className="font-semibold">{ticket.supplier}</td>
                    <td>{ticket.material}</td>
                    <td className="tabular text-right">
                      {ticket.invoicedLoads} / {ticket.scaleLoads}
                    </td>
                    <td className="tabular text-right">
                      {ticket.invoicedTons} / {ticket.scaleTons}
                    </td>
                    <td className={`tabular text-right font-semibold ${gap.flagged ? 'text-bad' : 'text-muted'}`}>{gap.flagged ? money(gap.dollars) : 'Normal'}</td>
                    <td className="text-right">
                      {ticket.status === 'open' && gap.flagged ? (
                        <Button
                          tone="amber"
                          onClick={() => {
                            if (!dispatch({ type: 'patchTicket', id: ticket.id, patch: { status: 'disputed' } })) return
                            dispatch({ type: 'bankSavings', entry: { id: `sv-${ticket.id}`, key: savingsKey.ticket(ticket.id), module: 'risk', jobId: ticket.jobId, title: `${ticket.supplier}: ${num(gap.tons, 0)} tons billed, not delivered`, amount: Math.round(gap.dollars), at: new Date().toISOString(), detail: 'Disputed against scale tickets' } })
                            toast(`${money(gap.dollars)} dispute logged.`)
                          }}
                        >
                          Dispute
                        </Button>
                      ) : (
                        <StatusPill label={ticket.status} tone={ticket.status === 'disputed' ? 'warn' : 'good'} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        </Panel>
      ) : null}
    </div>
  )
}
