import type { ReactNode } from 'react'

export function Stat({ label, value, hint, tone = 'plain' }: { label: string; value: string; hint?: string; tone?: 'plain' | 'good' | 'warn' | 'bad' }) {
  const color = { plain: 'text-white', good: 'text-[#7fe0ac]', warn: 'text-[#ffcf66]', bad: 'text-[#ff9c8f]' }[tone]
  return (
    <div className="min-w-0 px-3 py-2.5">
      <div className="text-[12px] text-[#a9bccd]">{label}</div>
      <div className={`tabular font-[family-name:var(--font-display)] text-2xl font-bold leading-tight ${color}`}>{value}</div>
      {hint ? <div className="text-[12px] text-[#c6d3df]">{hint}</div> : null}
    </div>
  )
}

/** Dark strip of headline numbers. */
export function StatBand({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-px overflow-hidden rounded-md bg-navy-3 [&>*]:bg-navy lg:grid-flow-col lg:auto-cols-fr lg:grid-cols-none">{children}</div>
}

export function NumberInput({ label, value, onChange, min = 0, max, step = 1, unit, slider }: { label: string; value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number; unit?: string; slider?: boolean }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 flex items-baseline justify-between gap-2 text-[12px] font-semibold text-muted">
        <span>{label}</span>
        {unit ? <span className="font-normal">{unit}</span> : null}
      </span>
      <span className="flex items-center gap-2">
        {slider ? <input type="range" className="h-9 min-w-0 flex-1 accent-amber" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} aria-label={`${label} slider`} /> : null}
        <input type="number" inputMode="decimal" className={`input tabular min-h-9 ${slider ? '!w-24' : ''}`} min={min} max={max} step={step} value={Number.isFinite(value) ? value : 0} onChange={(event) => onChange(Math.max(min, Number(event.target.value) || 0))} aria-label={label} />
      </span>
    </label>
  )
}

export function Notice({ tone = 'info', children, action }: { tone?: 'info' | 'good' | 'warn' | 'bad'; children: ReactNode; action?: ReactNode }) {
  const cls = { info: 'border-[#1f6fb2] bg-[#e8f2fb]', good: 'border-good bg-[#e8f6ee]', warn: 'border-warn bg-[#fff4d6]', bad: 'border-bad bg-[#fdecea]' }[tone]
  return (
    <div className={`flex flex-wrap items-center justify-between gap-2 rounded-md border-l-4 px-3 py-2 text-sm ${cls}`}>
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}

export function Meter({ value, tone = 'navy', height = 10 }: { value: number; tone?: 'navy' | 'good' | 'warn' | 'bad' | 'amber'; height?: number }) {
  const color = { navy: 'bg-navy', good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad', amber: 'bg-amber' }[tone]
  return (
    <div className="w-full overflow-hidden rounded-sm bg-well" style={{ height }}>
      <div className={`h-full ${color}`} style={{ width: `${Math.min(100, Math.max(0, value * 100))}%` }} />
    </div>
  )
}
