import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { projectBoard } from '../lib/cascade'
import { todayIso } from '../lib/format'
import { sampleForecast } from '../lib/opt/weather'
import { buildRisks } from '../lib/risk'
import { canOpen, MODULE_REGISTRY } from '../modules/registry'
import { usePlatform, useStore, type PlatformValue, type StoreValue } from '../store/context'
import { USER_ROLES, type RouteId, type UserRole } from '../types'

export interface SearchHit {
  id: string
  kind: string
  title: string
  detail: string
  route?: RouteId
  estimateId?: string
  jobId?: string
  voice?: boolean
  tenantId?: string
  role?: UserRole
}

function buildSearchIndex({ state, can }: StoreValue, platform: PlatformValue): SearchHit[] {
  const hits: SearchHit[] = [{ id: 'voice', kind: 'Action', title: 'Speak a note', detail: 'Voice capture in English or Spanish. Press Ctrl K again', voice: true }]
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
  for (const role of USER_ROLES) {
    if (role !== state.previewRole) hits.push({ id: `role-${role}`, kind: 'Role', title: `View as ${role}`, detail: 'Switch role and open its home screen', role })
  }
  for (const tenant of platform.index.tenants) {
    if (tenant.id !== platform.tenant.id) hits.push({ id: `tenant-${tenant.id}`, kind: 'Client', title: tenant.name, detail: `Switch client instance · ${tenant.city}`, tenantId: tenant.id })
  }
  for (const task of state.tasks) {
    hits.push({ id: `task-${task.id}`, kind: 'Task', title: task.title, detail: `${task.date} · ${task.zone} · ${task.status}`, route: 'huddle' })
  }
  if (can('page.risk')) {
    // Weather rows are left out here so opening search never waits on a forecast.
    const dry = { ...sampleForecast(0, 0, todayIso()), hours: [] }
    for (const risk of buildRisks(state, projectBoard(state), dry)) {
      hits.push({ id: `risk-${risk.id}`, kind: 'Risk', title: risk.title, detail: risk.detail, route: 'risk' })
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
      route: can('page.ratebook') ? 'rate-book' : 'my-week',
    })
  }
  return hits.filter((hit) => !hit.route || canOpen(hit.route, state.enabledModules, can))
}

export function GlobalSearch({
  onClose,
  onJump,
}: {
  onClose: () => void
  onJump: (hit: SearchHit) => void
}) {
  const store = useStore()
  const platform = usePlatform()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const hits = useMemo(() => buildSearchIndex(store, platform), [store, platform])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    const pool = q
      ? hits.filter((hit) => `${hit.kind} ${hit.title} ${hit.detail}`.toLowerCase().includes(q))
      : hits.filter((hit) => hit.kind === 'Action' || hit.kind === 'Module' || hit.kind === 'Role')
    return pool.slice(0, q ? 14 : 24)
  }, [hits, query])

  useEffect(() => {
    const id = window.setTimeout(() => inputRef.current?.focus(), 20)
    return () => window.clearTimeout(id)
  }, [])

  return (
    <div className="search-overlay fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-3 pt-[12vh] no-print">
      <button type="button" className="absolute inset-0" aria-label="Close search" onClick={onClose} />
      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-md border border-[#cbd3db] bg-[#ffffff] shadow-xl">
        <div className="flex items-center gap-2 border-b border-[#cbd3db] px-3 py-2">
          <Search size={16} className="text-[#526170]" />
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
            placeholder="Jump to a screen, task, risk, client, role, or unit"
            className="w-full bg-transparent text-sm outline-none"
            aria-label="Global search"
          />
          <kbd className="hidden rounded border border-[#cbd3db] px-1.5 py-0.5 text-[10px] text-[#526170] sm:inline">Esc</kbd>
        </div>
        <div className="max-h-[60vh] overflow-y-auto p-1">
          {results.length === 0 ? (
            <div className="px-3 py-6 text-center text-sm text-[#526170]">No matches in this workspace.</div>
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
                  <span className="block text-[11px] text-[#526170]">{hit.detail}</span>
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wide text-[#526170]">{hit.kind}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
