import { CloudRain, RefreshCw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BankButton } from '../components/BankButton'
import { Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { Button, Field, PageHeader, Panel, Select, TextInput } from '../components/ui'
import { useUi } from '../components/uiContext'
import { CITIES } from '../data/cities'
import { crewLaborBurn } from '../lib/crew'
import { clock, money, num, pct, shortDate, stamp } from '../lib/format'
import { evaporationRate, heatIndex, pourLabel, solvePour, summarizeDays, type HourPoint, type Level, type PourWindow } from '../lib/opt/weather'
import { savingsKey } from '../lib/portfolio'
import { useForecast } from '../services/useForecast'
import { useStore } from '../store/context'
import type { PourInputs } from '../typesOps'


const TONE: Record<Level, string> = { good: 'bg-[#d5efdf] text-[#14532f]', watch: 'bg-[#ffe9a8] text-[#5b3a00]', stop: 'bg-[#f6c4bd] text-[#7d1810]' }

export function WeatherOps() {
  const { state, dispatch } = useStore()
  const { go } = useUi()
  const { lat, lon } = state.company
  const { forecast, loading, refresh } = useForecast(lat, lon)
  const [picked, setPicked] = useState('')
  const input = state.optimizer.pour
  const days = useMemo(() => summarizeDays(forecast, input.concreteTempF), [forecast, input.concreteTempF])
  const result = useMemo(() => solvePour(forecast, input), [forecast, input])
  const set = (patch: Partial<PourInputs>) => dispatch({ type: 'setOptimizer', patch: { pour: { ...input, ...patch } } })
  const task = state.tasks.find((row) => row.id === input.taskId)
  const day = days.find((row) => row.date === picked) ?? days.find((row) => row.date === input.date) ?? days[0]
  const hours = forecast.hours.filter((row) => row.date === day?.date)
  const city = CITIES.find((row) => Math.abs(row.lat - lat) < 0.01 && Math.abs(row.lon - lon) < 0.01)
  const setSite = (next: { lat: number; lon: number }) => dispatch({ type: 'setSite', ...next })
  const moved = result.best && result.planned && (result.best.date !== result.planned.date || result.best.hour !== result.planned.hour)

  return (
    <div className="space-y-4">
      <PageHeader title="Weather & Cure" subtitle="Live forecast turned into go, watch, or stop for the work you have planned" />
      <div data-testid="weather-source">
        {forecast.source === 'live' ? (
          <Notice tone="good" action={<Button onClick={refresh} disabled={loading}><RefreshCw size={14} /> {loading ? 'Checking' : 'Refresh'}</Button>}>
            Live forecast from Open-Meteo, updated {stamp(forecast.fetchedAt)}.
          </Notice>
        ) : (
          <Notice tone="warn" action={<Button onClick={refresh} disabled={loading}><RefreshCw size={14} /> {loading ? 'Trying' : 'Try again'}</Button>}>
            {forecast.source === 'cached' ? `Offline. Using the forecast saved ${stamp(forecast.fetchedAt)}.` : loading ? 'Getting the live forecast. Showing sample weather until it arrives.' : 'The live forecast could not be reached. This is sample weather, so do not schedule from it.'}
          </Notice>
        )}
      </div>

      <StatBand>
        <Stat label="Planned pour, chance of trouble" value={result.planned ? pct(result.planned.riskPct * 100, 0) : '–'} hint={result.planned ? pourLabel(result.planned) : 'Outside the forecast'} tone={result.planned && result.planned.riskPct > 0.15 ? 'bad' : 'good'} />
        <Stat label="Best window" value={result.best ? clock(result.best.hour) : '–'} hint={result.best ? `${shortDate(result.best.date)}, ${pct(result.best.riskPct * 100, 0)} chance of trouble` : ''} tone="good" />
        <Stat label="Moving it saves" value={money(result.savings)} hint="expected rework and waiting" tone="good" />
        <Stat label="7-day strength in" value={Number.isFinite(result.strengthDays) ? `${num(result.strengthDays, 1)} days` : '–'} hint="maturity at forecast temps" />
      </StatBand>

      <Panel title="Seven days">
        <div className="scroll-x">
          <table className="w-full min-w-[820px] border-separate border-spacing-1 text-left text-[12px]" data-testid="weather-grid">
            <thead>
              <tr>
                <th className="w-24" />
                {days.map((row) => (
                  <th key={row.date} className="align-top font-normal">
                    <button type="button" onClick={() => setPicked(row.date)} aria-pressed={day?.date === row.date} className={`w-full rounded border-2 p-2 text-left ${day?.date === row.date ? 'border-navy bg-white' : 'border-transparent bg-paper'}`}>
                      <div className="font-bold text-navy">{shortDate(row.date)}</div>
                      <div className="tabular text-lg font-bold">
                        {Math.round(row.high)}° <span className="text-sm font-normal text-muted">{Math.round(row.low)}°</span>
                      </div>
                      <div className="tabular text-muted">
                        {row.rain >= 0.01 ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#1f6fb2]">
                            <CloudRain size={12} /> {row.rain.toFixed(2)} in
                          </span>
                        ) : (
                          'Dry'
                        )}
                        , {Math.round(row.wind)} mph
                      </div>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(days[0]?.checks ?? []).map((check, i) => (
                <tr key={check.id}>
                  <th className="pr-1 text-[13px] font-semibold text-navy">{check.label}</th>
                  {days.map((row) => (
                    <td key={row.date} className={`rounded p-1.5 align-top leading-snug ${TONE[row.checks[i].level]}`}>
                      <b className="capitalize">{row.checks[i].level === 'good' ? 'Go' : row.checks[i].level}</b>
                      <div>{row.checks[i].reason}</div>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Panel title="The pour">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Field label="Task on the board">
                  <Select
                    value={input.taskId}
                    className="min-h-10"
                    onChange={(event) => {
                      const next = state.tasks.find((row) => row.id === event.target.value)
                      set(next ? { taskId: next.id, date: next.date, startHour: next.startHour, crewBurn: Math.round(crewLaborBurn(state, next.crewId)) } : { taskId: '' })
                    }}
                  >
                    <option value="">Just a what-if</option>
                    {state.tasks
                      .filter((row) => row.weather === 'concrete' && row.status !== 'done')
                      .map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.title}, {shortDate(row.date)}
                        </option>
                      ))}
                  </Select>
                </Field>
              </div>
              <Field label="Date">
                <Select value={input.date} onChange={(event) => set({ date: event.target.value })} className="min-h-10">
                  {days.some((row) => row.date === input.date) ? null : <option value={input.date}>{shortDate(input.date)}</option>}
                  {days.map((row) => (
                    <option key={row.date} value={row.date}>
                      {shortDate(row.date)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Start">
                <Select value={input.startHour} onChange={(event) => set({ startHour: Number(event.target.value) })} className="min-h-10">
                  {Array.from({ length: 12 }, (_, i) => 4 + i).map((hour) => (
                    <option key={hour} value={hour}>
                      {clock(hour)}
                    </option>
                  ))}
                </Select>
              </Field>
              <NumberInput label="Concrete" unit="CY" value={input.volumeCy} onChange={(volumeCy) => set({ volumeCy })} />
              <NumberInput label="Price" unit="$/CY" value={input.costPerCy} onChange={(costPerCy) => set({ costPerCy })} />
              <div className="col-span-2">
                <NumberInput slider label="Concrete temperature" unit="°F" value={input.concreteTempF} min={45} max={100} onChange={(concreteTempF) => set({ concreteTempF })} />
              </div>
              <NumberInput label="Finish crew" unit="$/hr" value={input.crewBurn} onChange={(crewBurn) => set({ crewBurn })} />
            </div>
          </Panel>
          <Panel title="Jobsite">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Field label="City">
                  <Select
                    className="min-h-10"
                    value={city?.name ?? ''}
                    onChange={(event) => {
                      const next = CITIES.find((row) => row.name === event.target.value)
                      if (next) setSite(next)
                    }}
                  >
                    <option value="">Custom</option>
                    {CITIES.map((row) => (
                      <option key={row.name}>{row.name}</option>
                    ))}
                  </Select>
                </Field>
              </div>
              <Field label="Latitude">
                <TextInput key={`lat${lat}`} className="tabular" defaultValue={lat} onBlur={(event) => { const value = Number(event.target.value); if (Math.abs(value) <= 90 && value !== lat) setSite({ lat: value, lon }) }} />
              </Field>
              <Field label="Longitude">
                <TextInput key={`lon${lon}`} className="tabular" defaultValue={lon} onBlur={(event) => { const value = Number(event.target.value); if (Math.abs(value) <= 180 && value !== lon) setSite({ lat, lon: value }) }} />
              </Field>
            </div>
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel title="Planned against best">
            {result.planned && result.best ? (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  <WindowCard title="As planned" window={result.planned} bad={result.planned.total > result.best.total + 1} />
                  <WindowCard title={moved ? 'Better window' : 'Your plan is the best window'} window={result.best} />
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
                  {moved ? (
                    <BankButton
                      module="weather"
                      savingsKey={savingsKey.weather(state)}
                      jobId={task?.jobId ?? state.jobs[0]?.id ?? ''}
                      title={`${task?.title ?? 'Pour'} moved to ${pourLabel(result.best)}`}
                      amount={result.savings}
                      detail={result.planned.drivers.join('. ')}
                      label={task ? 'Move the pour and book it' : 'Book it'}
                      onApply={() => (task && result.best ? dispatch({ type: 'patchTask', id: task.id, patch: { date: result.best.date, startHour: result.best.hour }, reason: 'moved to a better weather window' }) : true)}
                    />
                  ) : null}
                  {result.hoursMoved > 0 ? (
                    <Button
                      className="min-h-11"
                      onClick={() => {
                        dispatch({ type: 'setOptimizer', patch: { crewload: { ...state.optimizer.crewload, jobId: task?.jobId ?? state.optimizer.crewload.jobId, slipHours: Math.max(1, Math.round((result.hoursMoved / 24) * 10)) } } })
                        go('crew-load')
                      }}
                    >
                      Price the lost {num(result.hoursMoved / 24, 1)} days in Crew Load
                    </Button>
                  ) : null}
                </div>
              </>
            ) : (
              <Notice>Pick a pour date inside the seven-day forecast.</Notice>
            )}
          </Panel>
          <Panel title={`Hour by hour, ${day ? shortDate(day.date) : ''}`}>
            <HourChart hours={hours} concreteF={input.concreteTempF} />
          </Panel>
          <p className="text-[13px] text-muted">
            Evaporation uses the ACI 305 nomograph equation. Set time and strength are maturity estimates for a plain mix, so follow your mix design and cylinder breaks. Rework cost is the chance of trouble times 2.4 times the concrete price. Heat index is the NWS formula.
          </p>
        </div>
      </div>
    </div>
  )
}

function WindowCard({ title, window: row, bad }: { title: string; window: PourWindow; bad?: boolean }) {
  return (
    <div className={`rounded-md border-2 p-3 ${bad ? 'border-bad bg-[#fff7f6]' : 'border-good bg-[#f3fbf6]'}`}>
      <div className="text-[13px] font-semibold text-muted">{title}</div>
      <div className="text-lg font-bold text-navy">{pourLabel(row)}</div>
      <dl className="tabular mt-1 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[13px]">
        <dt className="text-muted">Peak evaporation</dt>
        <dd className={row.peakEvap > 0.2 ? 'font-bold text-bad' : ''}>{row.peakEvap.toFixed(2)} lb/ft²/hr</dd>
        <dt className="text-muted">Rain before set</dt>
        <dd>{Math.round(row.rainChance)}%</dd>
        <dt className="text-muted">Low, first 24 hrs</dt>
        <dd className={row.minNext24 < 40 ? 'font-bold text-warn' : ''}>{Math.round(row.minNext24)}°F</dd>
        <dt className="text-muted">Initial set</dt>
        <dd>{num(row.setHours, 1)} hrs</dd>
        <dt className="text-muted">Expected cost</dt>
        <dd className="font-bold">{money(row.total)}</dd>
      </dl>
      {row.drivers.length ? (
        <ul className="mt-2 list-disc pl-4 text-[13px]">
          {row.drivers.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

function HourChart({ hours, concreteF }: { hours: HourPoint[]; concreteF: number }) {
  if (!hours.length) return <p className="text-sm text-muted">No hourly data for this day.</p>
  const W = 720
  const H = 210
  const temps = hours.flatMap((row) => [row.temp, row.dew])
  const low = Math.floor((Math.min(...temps) - 4) / 10) * 10
  const high = Math.ceil((Math.max(...temps) + 4) / 10) * 10
  const x = (hour: number) => 34 + (hour / 23) * (W - 50)
  const y = (value: number) => 14 + ((high - value) / (high - low || 1)) * 110
  const path = (pick: (row: HourPoint) => number) => hours.map((row, i) => `${i ? 'L' : 'M'}${x(row.hour)},${y(pick(row))}`).join('')
  const evap = hours.map((row) => evaporationRate(concreteF, row.temp, row.rh, row.wind))
  const top = Math.max(0.3, ...evap)
  return (
    <>
      <div className="mb-1 flex flex-wrap gap-x-4 text-[12px]">
        <span className="font-semibold text-[#b42318]">Air temperature</span>
        <span className="font-semibold text-[#1f6fb2]">Dew point</span>
        <span className="font-semibold text-muted">Bars: evaporation, red past 0.20</span>
      </div>
      <div className="scroll-x">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[560px]" role="img" aria-label="Hourly temperature, dew point, and evaporation rate">
          {[low, (low + high) / 2, high].map((row) => (
            <g key={row}>
              <line x1={34} x2={W - 16} y1={y(row)} y2={y(row)} stroke="#e4e9ee" />
              <text x={28} y={y(row) + 4} textAnchor="end" fontSize="11" fill="#526170">
                {row}°
              </text>
            </g>
          ))}
          <path d={path((row) => row.dew)} fill="none" stroke="#1f6fb2" strokeWidth="2.5" />
          <path d={path((row) => row.temp)} fill="none" stroke="#b42318" strokeWidth="2.5" />
          {hours.map((row, i) => {
            const h = (evap[i] / top) * 48
            return (
              <g key={row.hour}>
                <rect x={x(row.hour) - 9} y={186 - h} width={18} height={h} fill={evap[i] > 0.2 ? '#b42318' : evap[i] > 0.1 ? '#e0a01a' : '#9cc9ae'} rx="1">
                  <title>{`${clock(row.hour)}: ${Math.round(row.temp)}°F, ${Math.round(row.rh)}% RH, ${Math.round(row.wind)} mph, evaporation ${evap[i].toFixed(2)}, heat index ${Math.round(heatIndex(row.temp, row.rh))}`}</title>
                </rect>
                {row.precip >= 0.01 ? <circle cx={x(row.hour)} cy={8} r="4" fill="#1f6fb2" /> : null}
                {row.hour % 3 === 0 ? (
                  <text x={x(row.hour)} y={H - 6} textAnchor="middle" fontSize="11" fill="#526170">
                    {row.hour % 12 || 12}
                    {row.hour < 12 ? 'a' : 'p'}
                  </text>
                ) : null}
              </g>
            )
          })}
          <line x1={34} x2={W - 16} y1={186 - (0.2 / top) * 48} y2={186 - (0.2 / top) * 48} stroke="#b42318" strokeDasharray="4 3" />
        </svg>
      </div>
    </>
  )
}
