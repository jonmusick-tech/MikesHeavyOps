import { useEffect, useState } from 'react'
import { onToast, type Toast } from '../lib/toast'

const TONE = { good: 'border-good bg-[#e8f6ee] text-[#14532f]', warn: 'border-warn bg-[#fff4d6] text-[#6b4100]', bad: 'border-bad bg-[#fdecea] text-[#7d1810]' }

export function Toasts() {
  const [rows, setRows] = useState<Toast[]>([])
  useEffect(
    () =>
      onToast((row) => {
        setRows((prev) => [...prev, row].slice(-3))
        window.setTimeout(() => setRows((prev) => prev.filter((item) => item.id !== row.id)), row.tone === 'bad' ? 6000 : 3800)
      }),
    [],
  )
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-20 z-[70] flex flex-col items-center gap-2 px-3 lg:bottom-5" role="status" aria-live="polite">
      {rows.map((row) => (
        <div key={row.id} className={`max-w-md rounded-md border-l-4 px-3 py-2 text-sm font-semibold shadow-lg ${TONE[row.tone]}`}>
          {row.text}
        </div>
      ))}
    </div>
  )
}
