import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { MODULE_REGISTRY } from '../modules/registry'
import { useStore } from '../store/context'
import type { RouteId } from '../types'

export interface SearchHit {
  id: string
  kind: string
  title: string
  detail: string
  route: RouteId
  estimateId?: string
  jobId?: string
}

function buildSearchIndex(state: ReturnType<typeof useStore>['state']): SearchHit[] {
  const hits: SearchHit[] = []
  for (const mod of MODULE_REGISTRY) {
    if (mod.status !== 'active') continue
    for (const route of mod.routes) {
      hits.push({
        id: `mod-${route.id}`,
        kind: 'Module',
        title: route.label,
        detail: mod.label,
        route: route.id,
      })
    }
  }
  for (const estimate of state.estimates) {
    hits.push({
      id: `est-${estimate.id}`,
      kind: 'Bid',
      title: `${estimate.number} · ${estimate.name}`,
      detail: `${estimate.status} · ${estimate.owner}`,
      route: 'bid-entry',
      estimateId: estimate.id,
    })
  }
  for (const job of state.jobs) {
    hits.push({
      id: `job-${job.id}`,
      kind: 'Job',
      title: `${job.number} · ${job.name}`,
      detail: `${job.status} · ${job.owner}`,
      route: 'job-cost',
      jobId: job.id,
    })
  }
  for (const unit of state.equipment) {
    hits.push({
      id: `eq-${unit.id}`,
      kind: 'Equipment',
      title: `${unit.code} · ${unit.name}`,
      detail: `${unit.status} · ${unit.klass}`,
      route: 'fleet',
    })
  }
  for (const employee of state.rateBook.employees) {
    hits.push({
      id: `emp-${employee.id}`,
      kind: 'Employee',
      title: employee.name,
      detail: `${employee.role}${employee.active ? '' : ' · inactive'}`,
      route: 'rate-book',
    })
  }
  return hits
}

export function GlobalSearch({
  onClose,
  onJump,
}: {
  onClose: () => void
  onJump: (hit: SearchHit) => void
}) {
  const { state } = useStore()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const hits = useMemo(() => buildSearchIndex(state), [state])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const pool = q
      ? hits.filter((hit) => `${hit.kind} ${hit.title} ${hit.detail}`.toLowerCase().includes(q))
      : hits.filter((hit) => hit.kind === 'Module')
    return pool.slice(0, 12)
  }, [hits, query])

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 20)
    return () => window.clearTimeout(id)
  }, [])

  return (
    <div className="search-overlay fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-3 pt-[12vh] no-print">
      <button type="button" className="absolute inset-0" aria-label="Close search" onClick={onClose} />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-md border border-[#d7d0c3] bg-[#fffdf8] shadow-xl">
        <div className="flex items-center gap-2 border-b border-[#d7d0c3] px-3 py-2">
          <Search size={16} className="text-[#5c6b78]" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setActive(0)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') onClose()
              if (event.key === 'ArrowDown') {
                event.preventDefault()
                setActive((value) => Math.min(results.length - 1, value + 1))
              }
              if (event.key === 'ArrowUp') {
                event.preventDefault()
                setActive((value) => Math.max(0, value - 1))
              }
              if (event.key === 'Enter' && results[active]) {
                onJump(results[active])
              }
            }}
            placeholder="Jump to a bid, job, unit, employee, or module…"
            className="w-full bg-transparent text-sm outline-none"
            aria-label="Global search"
          />
          <kbd className="hidden rounded border border-[#d7d0c3] px-1.5 py-0.5 text-[10px] text-[#5c6b78] sm:inline">Esc</kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-1">
          {results.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-[#5c6b78]">No matches in this workspace.</div>
          ) : (
            results.map((hit, index) => (
              <button
                key={hit.id}
                type="button"
                data-active={index === active}
                className="search-hit flex w-full items-center justify-between gap-3 rounded px-3 py-2 text-left"
                onMouseEnter={() => setActive(index)}
                onClick={() => onJump(hit)}
              >
                <span>
                  <span className="block text-sm font-semibold text-[#0b1c2c]">{hit.title}</span>
                  <span className="block text-[11px] text-[#5c6b78]">{hit.detail}</span>
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#5c6b78]">{hit.kind}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
