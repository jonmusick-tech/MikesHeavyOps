export function BarChart({
  rows,
  keys,
}: {
  rows: { label: string; values: number[] }[]
  keys: { name: string; color: string }[]
}) {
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
        <div key={row.label} className="grid grid-cols-[88px_1fr] items-center gap-2">
          <div className="truncate text-[11px] text-[#5c6b78]">{row.label}</div>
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
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.variance)))
  return (
    <div className="space-y-2">
      {rows.map((row) => {
        const width = (Math.abs(row.variance) / max) * 50
        const positive = row.variance >= 0
        return (
          <div key={row.label} className="grid grid-cols-[88px_1fr] items-center gap-2">
            <div className="truncate text-[11px] text-[#5c6b78]">{row.label}</div>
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
