import {
  BarChart3,
  Binoculars,
  BookOpen,
  ClipboardList,
  Database,
  FileSpreadsheet,
  HardHat,
  LayoutDashboard,
  Menu,
  NotebookPen,
  Shield,
  Truck,
  Users,
  Wrench,
  X,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { RouteId } from '../types'
import { useStore } from '../store/context'
import { Select } from './ui'

const NAV: { group: string; items: { id: RouteId; label: string; icon: typeof LayoutDashboard }[] }[] = [
  { group: 'Suite', items: [{ id: 'overview', label: 'Operations Overview', icon: LayoutDashboard }] },
  {
    group: 'HeavyBid',
    items: [
      { id: 'bid-entry', label: 'Estimate Entry', icon: FileSpreadsheet },
      { id: 'bid-summary', label: 'Bid Summary & Markup', icon: BarChart3 },
    ],
  },
  {
    group: 'HeavyJob',
    items: [
      { id: 'job-cost', label: 'Job Costing', icon: ClipboardList },
      { id: 'timecard', label: 'Foreman Timecard', icon: HardHat },
      { id: 'production', label: 'Production History', icon: Binoculars },
      { id: 'diary', label: 'Daily Diary / T&M', icon: NotebookPen },
      { id: 'changes', label: 'Change Orders', icon: FileSpreadsheet },
    ],
  },
  {
    group: 'Field & Shop',
    items: [
      { id: 'dispatch', label: 'Resource Planner', icon: Users },
      { id: 'fleet', label: 'Fleet / Equipment360', icon: Wrench },
      { id: 'safety', label: 'HeavyJob Safety', icon: Shield },
    ],
  },
  {
    group: 'Company',
    items: [
      { id: 'rate-book', label: 'Rate Book / Settings', icon: BookOpen },
      { id: 'data-tools', label: 'Data Tools', icon: Database },
    ],
  },
]

export function Layout({
  route,
  onRoute,
  children,
}: {
  route: RouteId
  onRoute: (route: RouteId) => void
  children: ReactNode
}) {
  const { state, dispatch, estimate, job } = useStore()
  const [open, setOpen] = useState(false)

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded bg-[#e0a01a] text-[#1a1406]">
            <Truck size={18} />
          </div>
          <div>
            <div className="font-[family-name:var(--font-display)] text-lg font-bold tracking-wide text-white">HeavyOps</div>
            <div className="text-[10px] uppercase tracking-[0.12em] text-[#f0c14d]">HCSS Construction Suite</div>
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {NAV.map((group) => (
          <div key={group.group} className="mb-4">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8aa0b5]">{group.group}</div>
            {group.items.map((item) => {
              const Icon = item.icon
              const active = route === item.id
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onRoute(item.id)
                    setOpen(false)
                  }}
                  className={`mb-0.5 flex w-full items-center gap-2 rounded px-2 py-2 text-left text-[13px] ${
                    active ? 'bg-[#e0a01a] font-semibold text-[#1a1406]' : 'text-[#d7e2ec] hover:bg-white/10'
                  }`}
                >
                  <Icon size={15} />
                  {item.label}
                </button>
              )
            })}
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 px-3 py-3 text-[10px] leading-relaxed text-[#8aa0b5]">
        Unofficial HCSS-style suite. Not affiliated with Heavy Construction Systems Specialists, LLC.
      </div>
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-[#f3efe6]">
      <aside className="hidden w-64 shrink-0 bg-[#0b1c2c] lg:block">{nav}</aside>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button type="button" className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} aria-label="Close menu" />
          <div className="relative h-full w-72 bg-[#0b1c2c]">{nav}</div>
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#d7d0c3] bg-[#12283c] text-white no-print">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2">
            <button type="button" className="rounded p-1 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">{state.company.name || 'HeavyOps'}</div>
              <div className="truncate text-[11px] text-[#f0c14d]">{state.company.city || 'Civil construction operations'}</div>
            </div>
            <Select
              value={estimate?.id ?? ''}
              onChange={(event) => dispatch({ type: 'selectEstimate', id: event.target.value })}
              className="w-full max-w-[220px] bg-white text-[#1c2834] sm:w-auto"
            >
              {state.estimates.length === 0 ? <option value="">No estimates</option> : null}
              {state.estimates.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.number} · {row.name}
                </option>
              ))}
            </Select>
            <Select
              value={job?.id ?? ''}
              onChange={(event) => dispatch({ type: 'selectJob', id: event.target.value })}
              className="w-full max-w-[220px] bg-white text-[#1c2834] sm:w-auto"
            >
              {state.jobs.length === 0 ? <option value="">No jobs</option> : null}
              {state.jobs.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.number} · {row.name}
                </option>
              ))}
            </Select>
          </div>
        </header>
        <main className="min-w-0 flex-1 p-3 md:p-4">{children}</main>
      </div>
    </div>
  )
}
