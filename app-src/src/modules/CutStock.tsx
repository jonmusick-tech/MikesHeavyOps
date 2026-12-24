import { Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BankButton } from '../components/BankButton'
import { Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { MicButton } from '../components/MicButton'
import { Button, Field, PageHeader, Panel, Select, TextInput } from '../components/ui'
import { money, pct, uid } from '../lib/format'
import { feetInches, parseCutList, parseLength, solveCuts, type CutBin, type CutPlan } from '../lib/opt/cutstock'
import { savingsKey } from '../lib/portfolio'
import { withDigits } from '../lib/voice/numbers'
import { useStore } from '../store/context'
import type { CutInputs } from '../typesOps'

const PRESETS: { label: string; patch: Pick<CutInputs, 'material' | 'stocks' | 'kerf' | 'jointAllowance' | 'reusableMin' | 'remnants' | 'pieces'> }[] = [
  {
    label: '8 in. PVC pipe',
    patch: {
      material: '8 in. SDR-35 PVC, 20 ft sticks', stocks: [{ id: 'st-20', length: 240, price: 168 }], kerf: 0.125, jointAllowance: 6, reusableMin: 36, remnants: [96, 62],
      pieces: [
        { id: 'cp-1', label: 'MH-4 stub', length: 88, qty: 6 }, { id: 'cp-2', label: 'Lateral riser', length: 134, qty: 7 }, { id: 'cp-3', label: 'Cleanout tee', length: 52, qty: 9 },
        { id: 'cp-4', label: 'Closure piece', length: 146, qty: 4 }, { id: 'cp-5', label: 'Service tie-in', length: 71, qty: 5 }, { id: 'cp-6', label: 'Crossing run', length: 318, qty: 2 },
      ],
    },
  },
  {
    label: '#5 rebar',
    patch: {
      material: '#5 rebar, 20 and 40 ft', stocks: [{ id: 'st-20', length: 240, price: 16.7 }, { id: 'st-40', length: 480, price: 32.4 }], kerf: 0.0625, jointAllowance: 30, reusableMin: 48, remnants: [118, 118, 76],
      pieces: [{ id: 'rb-1', label: 'Verticals', length: 102, qty: 38 }, { id: 'rb-2', label: 'Horizontals', length: 222, qty: 24 }, { id: 'rb-3', label: 'Dowels', length: 42, qty: 46 }, { id: 'rb-4', label: 'Corner bars', length: 64, qty: 18 }],
    },
  },
  {
    label: '1 in. EMT conduit',
    patch: {
      material: '1 in. EMT, 10 ft', stocks: [{ id: 'st-10', length: 120, price: 14.8 }], kerf: 0.0625, jointAllowance: 1, reusableMin: 24, remnants: [54, 40],
      pieces: [{ id: 'em-1', label: 'Panel drop', length: 74, qty: 9 }, { id: 'em-2', label: 'Pull box run', length: 43, qty: 14 }, { id: 'em-3', label: 'Pole riser', length: 101, qty: 6 }, { id: 'em-4', label: 'Offset', length: 27, qty: 12 }],
    },
  },
]

const COLORS = ['#1f6fb2', '#1f7a4d', '#6b4fa3', '#b86e00', '#3c4a57', '#a33b5e', '#17808a', '#7a5c1e']

export function CutStock() {
  const { state, dispatch } = useStore()
  const input = state.optimizer.cut
  const [paste, setPaste] = useState('')
  const [rejected, setRejected] = useState<string[]>([])
  const [view, setView] = useState<'best' | 'naive'>('best')
  const result = useMemo(() => solveCuts(input), [input])
  const set = (patch: Partial<CutInputs>) => dispatch({ type: 'setOptimizer', patch: { cut: { ...input, ...patch } } })
  const labels = [...new Set(input.pieces.map((row) => row.label))]
  const colorOf = (label: string) => COLORS[Math.max(0, labels.indexOf(label.split(' · ')[0])) % COLORS.length]
  const plan = view === 'best' ? result.best : result.naive

  const load = (text: string) => {
    // Spoken lists arrive as sentences: "four pieces at seven foot four, six at ninety inches".
    const parsed = parseCutList(withDigits(text).replace(/\band\b/gi, ';').replace(/,\s*(?=\d+\s*(?:@|x|pieces?|pcs?|sticks?|piezas))/gi, ';'))
    setRejected(parsed.rejected)
    if (parsed.pieces.length) {
      set({ pieces: [...input.pieces, ...parsed.pieces.map((row) => ({ ...row, id: uid('cp') }))] })
      setPaste('')
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Pipe & Rebar Cuts" subtitle="Which stick each piece comes from, so fewer go in the scrap bin" />
      <div data-testid="cut-stats">
        <StatBand>
          <Stat label="Saved on this list" value={money(result.dollarsSaved)} hint={`${result.sticksSaved} fewer stick${result.sticksSaved === 1 ? '' : 's'} to buy`} tone="good" />
          <Stat label="Sticks to buy" value={String(result.best.newSticks)} hint={`${result.naive.newSticks} if cut in list order`} />
          <Stat label="Scrap" value={pct(result.best.wastePct)} hint={`${pct(result.naive.wastePct)} in list order`} tone={result.best.wastePct > 8 ? 'warn' : 'good'} />
          <Stat label="Back in the rack" value={feetInches(result.best.reusableInches)} hint={`${result.best.remnantsUsed} old drop${result.best.remnantsUsed === 1 ? '' : 's'} used first`} />
        </StatBand>
      </div>
      {result.tooLong.length ? <Notice tone="bad">Add a stock length first. {result.tooLong.map((row) => row.label).join(', ')} cannot be cut.</Notice> : null}
      <div className="flex flex-wrap items-center gap-2">
        {PRESETS.map((row) => (
          <Button key={row.label} className="min-h-10" tone={input.material === row.patch.material ? 'navy' : 'ghost'} onClick={() => set(row.patch)}>
            {row.label}
          </Button>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
        <div className="min-w-0 space-y-4">
          <Panel title="Cut list">
            <div className="space-y-1.5">
              <div className="grid grid-cols-[minmax(0,1fr)_84px_62px_36px] gap-1.5 text-[12px] font-semibold text-muted">
                <span>Piece</span>
                <span>Length</span>
                <span>Qty</span>
                <span />
              </div>
              {input.pieces.map((row) => (
                <div key={row.id} className="grid grid-cols-[minmax(0,1fr)_84px_62px_36px] items-center gap-1.5">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: colorOf(row.label) }} />
                    <TextInput value={row.label} aria-label="Piece name" onChange={(event) => set({ pieces: input.pieces.map((item) => (item.id === row.id ? { ...item, label: event.target.value } : item)) })} />
                  </span>
                  <LengthInput inches={row.length} onChange={(length) => set({ pieces: input.pieces.map((item) => (item.id === row.id ? { ...item, length } : item)) })} />
                  <TextInput className="tabular" type="number" min={0} aria-label="Quantity" value={row.qty} onChange={(event) => set({ pieces: input.pieces.map((item) => (item.id === row.id ? { ...item, qty: Math.max(0, Math.round(Number(event.target.value) || 0)) } : item)) })} />
                  <button type="button" className="grid h-9 w-9 place-items-center rounded text-bad hover:bg-[#fdecea]" onClick={() => set({ pieces: input.pieces.filter((item) => item.id !== row.id) })} aria-label={`Remove ${row.label}`}>
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>
            <Button className="mt-2" onClick={() => set({ pieces: [...input.pieces, { id: uid('cp'), label: `Piece ${input.pieces.length + 1}`, length: 72, qty: 1 }] })}>
              <Plus size={14} /> Add a piece
            </Button>
            <div className="mt-3 border-t border-line pt-3">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold text-navy">Paste or speak a list</span>
                <MicButton label="cut list" onText={(text) => setPaste(text)} />
              </div>
              <textarea className="input min-h-20 text-[13px]" value={paste} onChange={(event) => setPaste(event.target.value)} placeholder={"Riser, 7'6\", 4\n6 @ 52 in, Cleanout"} aria-label="Paste cut list" data-testid="cut-paste" />
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <Button tone="navy" disabled={!paste.trim()} onClick={() => load(paste)} data-testid="cut-load">
                  Add to list
                </Button>
                <span className="text-[12px] text-muted">Name, length, quantity. Plain numbers are feet.</span>
              </div>
              {rejected.length ? <p className="mt-1.5 text-[13px] text-bad">Could not read: {rejected.join('; ')}</p> : null}
            </div>
          </Panel>
          <Panel title="Stock and saw">
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Field label="Material">
                  <TextInput value={input.material} onChange={(event) => set({ material: event.target.value })} />
                </Field>
              </div>
              {input.stocks.map((row) => (
                <div key={row.id} className="col-span-2 grid grid-cols-[1fr_1fr_36px] items-end gap-2">
                  <Field label="Stick length">
                    <LengthInput inches={row.length} onChange={(length) => set({ stocks: input.stocks.map((item) => (item.id === row.id ? { ...item, length } : item)) })} />
                  </Field>
                  <NumberInput label="Price each" unit="$" value={row.price} step={0.1} onChange={(price) => set({ stocks: input.stocks.map((item) => (item.id === row.id ? { ...item, price } : item)) })} />
                  <button type="button" className="grid h-9 w-9 place-items-center text-bad disabled:opacity-30" disabled={input.stocks.length === 1} onClick={() => set({ stocks: input.stocks.filter((item) => item.id !== row.id) })} aria-label="Remove stock length">
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              <Button className="col-span-2" onClick={() => set({ stocks: [...input.stocks, { id: uid('st'), length: 480, price: (input.stocks[0]?.price ?? 50) * 2 }] })}>
                <Plus size={14} /> Another stick length
              </Button>
              <NumberInput label="Saw kerf" unit="in" value={input.kerf} step={0.0625} onChange={(kerf) => set({ kerf })} />
              <NumberInput label="Bell or coupling" unit="in per joint" value={input.jointAllowance} step={0.5} onChange={(jointAllowance) => set({ jointAllowance })} />
              <NumberInput label="Keep drops over" unit="in" value={input.reusableMin} onChange={(reusableMin) => set({ reusableMin })} />
              <Field label="Drops in the rack">
                <TextInput key={input.material} defaultValue={input.remnants.map((row) => feetInches(row)).join(', ')} onBlur={(event) => set({ remnants: event.target.value.split(',').map((row) => parseLength(row)).filter((row): row is number => Boolean(row)) })} placeholder={"8', 5'-2\""} />
              </Field>
              <div className="col-span-2">
                <Field label="Job">
                  <Select value={input.jobId} onChange={(event) => set({ jobId: event.target.value })}>
                    {state.jobs.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.number} · {row.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
          </Panel>
        </div>

        <Panel
          title="Cut map"
          actions={
            <div className="flex rounded border border-line bg-well p-0.5">
              {(['best', 'naive'] as const).map((id) => (
                <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`min-h-9 rounded px-3 text-[12px] font-bold ${view === id ? 'bg-navy text-white' : ''}`}>
                  {id === 'best' ? 'Best plan' : 'List order'}
                </button>
              ))}
            </div>
          }
        >
          <CutMap plan={plan} colorOf={colorOf} />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <p className="text-[13px] text-muted">
              {result.best.method}. {result.best.newSticks === result.lowerBoundSticks ? 'No plan can use fewer sticks.' : `The theoretical floor is ${result.lowerBoundSticks} sticks.`}
              {result.joints ? ` ${result.joints} coupled joint${result.joints === 1 ? '' : 's'} on long runs.` : ''} Drops worth {money(result.best.dropCredit)} go back in the rack, not counted as savings.
            </p>
            <BankButton module="cutstock" savingsKey={savingsKey.cutstock(state)} jobId={input.jobId} title={`Cut plan: ${input.material}`} amount={result.dollarsSaved} detail={`${result.best.newSticks} sticks instead of ${result.naive.newSticks}`} label="Use this plan and book it" />
          </div>
        </Panel>
      </div>
    </div>
  )
}

function LengthInput({ inches, onChange }: { inches: number; onChange: (inches: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <TextInput
      className="tabular"
      aria-label="Length"
      value={draft ?? feetInches(inches)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        const next = draft === null ? null : parseLength(draft)
        if (next && next > 0) onChange(next)
        setDraft(null)
      }}
    />
  )
}

function CutMap({ plan, colorOf }: { plan: CutPlan; colorOf: (label: string) => string }) {
  const longest = Math.max(1, ...plan.bins.map((row) => row.stockLength))
  const W = 760
  const H = 34
  const groups: { bin: CutBin; count: number }[] = []
  for (const bin of plan.bins) {
    const key = JSON.stringify([bin.source, bin.stockLength, bin.segments])
    const same = groups.find((row) => JSON.stringify([row.bin.source, row.bin.stockLength, row.bin.segments]) === key)
    if (same) same.count += 1
    else groups.push({ bin, count: 1 })
  }
  if (!groups.length) return <p className="text-sm text-muted">Add a piece to see the plan.</p>
  return (
    <div className="scroll-x">
      <svg width={W + 150} height={groups.length * H + 8} role="img" aria-label="Stick by stick cut map" data-testid="cut-map">
        <defs>
          <pattern id="scrap" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="7" height="7" fill="#fdecea" />
            <line x1="0" y1="0" x2="0" y2="7" stroke="#b42318" strokeWidth="2" />
          </pattern>
        </defs>
        {groups.map(({ bin, count }, i) => {
          const scale = W / longest
          let x = 66
          return (
            <g key={i} transform={`translate(0 ${i * H + 4})`}>
              <text x={0} y={17} fontSize="12" fontWeight="700" fill="#0b1c2c">
                {count > 1 ? `${count} × ` : ''}
                {bin.source === 'remnant' ? 'Drop' : feetInches(bin.stockLength)}
              </text>
              {bin.segments.map((segment, s) => {
                const w = segment.length * scale
                const at = x
                x += w + Math.max(1, (bin.lost / bin.segments.length) * scale)
                return (
                  <g key={s}>
                    <rect x={at} y={0} width={w} height={25} fill={colorOf(segment.label)} rx="2" />
                    <svg x={at} y={0} width={w} height={25}>
                      <text x={5} y={16} fontSize="11" fontWeight="600" fill="#fff">
                        {feetInches(segment.length)} {segment.label}
                      </text>
                    </svg>
                    <title>
                      {segment.label}: {feetInches(segment.length)}
                    </title>
                  </g>
                )
              })}
              {bin.drop > 0.25 ? (
                <g>
                  <rect x={x} y={0} width={Math.max(2, bin.drop * scale)} height={25} fill={bin.reusable ? '#cfead9' : 'url(#scrap)'} stroke={bin.reusable ? '#1f7a4d' : '#b42318'} strokeDasharray={bin.reusable ? '4 3' : undefined} rx="2" />
                  {bin.drop * scale > 44 ? (
                    <text x={x + 5} y={16} fontSize="11" fontWeight="700" fill={bin.reusable ? '#14532f' : '#7d1810'}>
                      {feetInches(bin.drop)} {bin.reusable ? 'keep' : 'scrap'}
                    </text>
                  ) : null}
                  <title>
                    {feetInches(bin.drop)} {bin.reusable ? 'reusable drop' : 'scrap'}
                  </title>
                </g>
              ) : null}
            </g>
          )
        })}
      </svg>
    </div>
  )
}
