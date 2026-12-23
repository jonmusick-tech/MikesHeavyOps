export function BarChart({
  rows,
  keys,
}: {
  rows: { label: string; values: number[] }[]
  keys: { name: string; color: string }[]
}) {
  if (rows.length === 0) {
    return <div className="text-sm text-[#5c6b78]">No series to chart yet.</div>
  }
  const max = Math.max(1, ...rows.flatMap((row) => row.values))
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-3 text-[11px] text-[#5c6b78]">
        {keys.map((key) => (
          <span key={key.name} className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm" style={{ background: key.color }} />
            {key.name}
          </span>
        ))}
      </div>
      {rows.map((row) => (
        <div key={row.label} className="grid grid-cols-[72px_1fr] items-center gap-2 sm:grid-cols-[88px_1fr]">
          <div className="truncate text-[11px] text-[#5c6b78]" title={row.label}>
            {row.label}
          </div>
          <div className="space-y-1">
            {row.values.map((value, index) => (
              <div key={keys[index]?.name ?? index} className="h-2 rounded-sm bg-[#efe9dc]">
                <div
                  className="h-2 rounded-sm"
                  style={{ width: `${Math.max(2, (value / max) * 100)}%`, background: keys[index]?.color ?? '#0b1c2c' }}
                />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

export function VarianceChart({
  rows,
}: {
  rows: { label: string; variance: number }[]
}) {
  if (rows.length === 0) {
    return <div className="text-sm text-[#5c6b78]">No variance to chart yet.</div>
  }
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.variance)))
  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const width = (Math.abs(row.variance) / max) * 50
        const positive = row.variance >= 0
        return (
          <div key={row.label} className="grid grid-cols-[72px_1fr] items-center gap-2 sm:grid-cols-[88px_1fr]">
            <div className="truncate text-[11px] text-[#5c6b78]" title={row.label}>
              {row.label}
            </div>
            <div className="relative h-3 rounded-sm bg-[#efe9dc]">
              <div className="absolute inset-y-0 left-1/2 w-px bg-[#c8c0b2]" />
              <div
                className="absolute inset-y-0 rounded-sm"
                style={{
                  background: positive ? '#1f7a4d' : '#b42318',
                  width: `${width}%`,
                  left: positive ? '50%' : `${50 - width}%`,
                }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

export function GroupedColumnChart({
  rows,
  keys,
  height = 180,
}: {
  rows: { label: string; values: number[] }[]
  keys: { name: string; color: string }[]
  height?: number
}) {
  if (rows.length === 0) {
    return <div className="text-sm text-[#5c6b78]">No cost codes to chart yet.</div>
  }
  const max = Math.max(1, ...rows.flatMap((row) => row.values))
  const groupWidth = 56
  const width = Math.max(320, rows.length * groupWidth + 36)
  const chartHeight = height
  const plotTop = 12
  const plotBottom = chartHeight - 28
  const plotHeight = plotBottom - plotTop
  const barWidth = Math.max(6, (groupWidth - 16) / keys.length)

  return (
    <div className="max-w-full overflow-x-auto">
      <div className="mb-2 flex flex-wrap gap-3 text-[11px] text-[#5c6b78]">
        {keys.map((key) => (
          <span key={key.name} className="inline-flex items-center gap-1">
            <span className="h-2 w-2 rounded-sm" style={{ background: key.color }} />
            {key.name}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${width} ${chartHeight}`} className="h-auto w-full min-w-[320px]" role="img" aria-label="Budget vs actual vs projected">
        <line x1="24" y1={plotBottom} x2={width - 8} y2={plotBottom} stroke="#d7d0c3" />
        {rows.map((row, rowIndex) => {
          const x0 = 32 + rowIndex * groupWidth
          return (
            <g key={row.label}>
              {row.values.map((value, index) => {
                const h = (value / max) * plotHeight
                const x = x0 + index * barWidth
                return <rect key={keys[index]?.name ?? index} x={x} y={plotBottom - h} width={barWidth - 2} height={Math.max(h, 1)} fill={keys[index]?.color ?? '#0b1c2c'} rx="1" />
              })}
              <text x={x0 + (keys.length * barWidth) / 2} y={chartHeight - 8} textAnchor="middle" fontSize="9" fill="#5c6b78">
                {row.label}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function DonutChart({
  slices,
  centerLabel,
  centerValue,
}: {
  slices: { label: string; value: number; color: string }[]
  centerLabel: string
  centerValue: string
}) {
  const total = slices.reduce((sum, slice) => sum + slice.value, 0)
  const radius = 54
  const stroke = 16
  const circ = 2 * Math.PI * radius
  const arcs = slices.reduce<{ label: string; color: string; length: number; offset: number }[]>((list, slice) => {
    const length = total > 0 ? (slice.value / total) * circ : 0
    const offset = list.reduce((sum, row) => sum + row.length, 0)
    return [...list, { label: slice.label, color: slice.color, length, offset }]
  }, [])

  return (
    <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-center">
      <svg viewBox="0 0 140 140" className="h-36 w-36 shrink-0" role="img" aria-label={centerLabel}>
        <circle cx="70" cy="70" r={radius} fill="none" stroke="#efe9dc" strokeWidth={stroke} />
        {total > 0
          ? arcs.map((slice) => (
              <circle
                key={slice.label}
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={stroke}
                strokeDasharray={`${slice.length} ${circ - slice.length}`}
                strokeDashoffset={-slice.offset}
                transform="rotate(-90 70 70)"
              />
            ))
          : null}
        <text x="70" y="66" textAnchor="middle" fontSize="16" fontWeight="700" fill="#0b1c2c">
          {centerValue}
        </text>
        <text x="70" y="82" textAnchor="middle" fontSize="9" fill="#5c6b78">
          {centerLabel}
        </text>
      </svg>
      <div className="w-full space-y-1.5">
        {slices.map((slice) => (
          <div key={slice.label} className="flex items-center justify-between gap-3 text-sm">
            <span className="inline-flex items-center gap-2 text-[#1c2834]">
              <span className="h-2.5 w-2.5 rounded-sm" style={{ background: slice.color }} />
              {slice.label}
            </span>
            <span className="tabular font-semibold">{slice.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function StackedHealthBar({
  segments,
}: {
  segments: { label: string; value: number; color: string }[]
}) {
  const total = Math.max(1, segments.reduce((sum, row) => sum + row.value, 0))
  return (
    <div>
      <div className="flex h-4 overflow-hidden rounded-sm bg-[#efe9dc]">
        {segments.map((segment) => (
          <div
            key={segment.label}
            title={`${segment.label}: ${segment.value}`}
            style={{ width: `${(segment.value / total) * 100}%`, background: segment.color }}
          />
        ))}
      </div>
      <div className="mt-2 grid gap-1 sm:grid-cols-2">
        {segments.map((segment) => (
          <div key={segment.label} className="flex items-center justify-between text-[12px]">
            <span className="inline-flex items-center gap-1.5 text-[#5c6b78]">
              <span className="h-2 w-2 rounded-sm" style={{ background: segment.color }} />
              {segment.label}
            </span>
            <span className="tabular font-semibold">{segment.value}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
