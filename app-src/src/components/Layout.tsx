import { Bot, Menu, Search, Truck, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { navSections, roleSeesModule } from '../modules/registry'
import { useStore } from '../store/context'
import { USER_ROLES, type RouteId, type UserRole } from '../types'
import { CopilotPanel } from './CopilotPanel'
import { GlobalSearch, type SearchHit } from './GlobalSearch'
import { Select } from './ui'

export function Layout({
  route,
  onRoute,
  onJump,
  children,
}: {
  route: RouteId
  onRoute: (route: RouteId) => void
  onJump: (route: RouteId, extras?: { estimateId?: string; jobId?: string }) => void
  children: ReactNode
}) {
  const { state, dispatch, estimate, job } = useStore()
  const [open, setOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [copilotOpen, setCopilotOpen] = useState(false)
  const sections = navSections(state.enabledModules)
  const accent = state.company.accent || '#e0a01a'

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearchOpen(true)
      }
      if (event.key === 'Escape') {
        setSearchOpen(false)
        setCopilotOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const jumpHit = (hit: SearchHit) => {
    onJump(hit.route, { estimateId: hit.estimateId, jobId: hit.jobId })
    setSearchOpen(false)
    setOpen(false)
  }

  const nav = (
    <nav className="flex h-full flex-col">
      <div className="border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 place-items-center rounded text-[#1a1406]" style={{ background: accent }}>
            <Truck size={18} />
          </div>
          <div className="min-w-0">
            <div className="truncate font-[family-name:var(--font-display)] text-lg font-bold tracking-wide text-white">
              HeavyOps
            </div>
            <div className="text-[10px] uppercase tracking-[0.12em]" style={{ color: accent }}>
              HCSS Construction Suite
            </div>
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {sections.map((section) => (
          <div key={section.id} className="mb-4">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8aa0b5]">{section.label}</div>
            {section.modules.map((mod) => {
              const dimmed = !roleSeesModule(state.previewRole, mod)
              return (
                <div key={mod.id} className={dimmed ? 'opacity-55' : ''}>
                  {mod.routes.length > 1 ? (
                    <div className="px-2 pb-1 pt-1 text-[10px] uppercase tracking-wide text-[#6f8498]">{mod.shortLabel}</div>
                  ) : null}
                  {mod.routes.map((item) => {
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
                          active ? 'font-semibold text-[#1a1406]' : 'text-[#d7e2ec] hover:bg-white/10'
                        }`}
                        style={active ? { background: accent } : undefined}
                      >
                        <Icon size={15} />
                        {item.label}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 px-3 py-3 text-[10px] leading-relaxed text-[#8aa0b5]">
        Role preview: {state.previewRole}. Dimmed items sit outside that role’s usual access. Beta keeps every screen open.
      </div>
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-[#f3efe6]">
      <aside className="hidden w-64 shrink-0 bg-[#0b1c2c] lg:block no-print">{nav}</aside>
      {open ? (
        <div className="fixed inset-0 z-40 flex lg:hidden no-print">
          <div className="relative h-full w-72 bg-[#0b1c2c]">{nav}</div>
          <button type="button" className="h-full flex-1 bg-black/50" onClick={() => setOpen(false)} aria-label="Close menu" />
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-[#d7d0c3] bg-[#12283c] text-white no-print">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2">
            <button type="button" className="rounded p-1 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold">HeavyOps</div>
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className="inline-flex max-w-full truncate rounded px-1.5 py-0.5 text-[11px] font-semibold text-[#1a1406]"
                  style={{ background: accent }}
                  title={state.company.name || 'Company'}
                >
                  {state.company.name || 'Company'}
                </span>
                <span className="hidden truncate text-[11px] text-white/70 sm:inline">
                  {state.company.location || state.company.city || 'Civil construction operations'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 rounded border border-white/15 bg-white/5 px-2 py-1.5 text-[12px] text-[#d7e2ec] hover:bg-white/10"
              aria-label="Open global search"
            >
              <Search size={14} />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden rounded bg-black/20 px-1 text-[10px] md:inline">Ctrl K</kbd>
            </button>
            <Select
              value={state.previewRole}
              onChange={(event) => dispatch({ type: 'setPreviewRole', role: event.target.value as UserRole })}
              className="w-[168px] max-w-full bg-white text-[#1c2834]"
              aria-label="Role preview"
            >
              {USER_ROLES.map((role) => (
                <option key={role}>{role}</option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => setCopilotOpen(true)}
              className="inline-flex items-center gap-1 rounded px-2 py-1.5 text-[12px] font-semibold text-[#1a1406]"
              style={{ background: accent }}
              aria-label="Open AI Copilot"
            >
              <Bot size={14} />
              <span className="hidden sm:inline">Copilot</span>
            </button>
          </div>
          <div className="flex flex-wrap gap-2 border-t border-white/10 px-3 py-2">
            <Select
              value={estimate?.id ?? ''}
              onChange={(event) => dispatch({ type: 'selectEstimate', id: event.target.value })}
              className="w-full min-w-0 flex-1 bg-white text-[#1c2834] sm:max-w-[260px] sm:flex-none"
              aria-label="Active estimate"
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
              className="w-full min-w-0 flex-1 bg-white text-[#1c2834] sm:max-w-[260px] sm:flex-none"
              aria-label="Active job"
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

      {searchOpen ? <GlobalSearch onClose={() => setSearchOpen(false)} onJump={jumpHit} /> : null}

      {copilotOpen ? (
        <div className="copilot-drawer fixed inset-0 z-50 no-print">
          <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close Copilot" onClick={() => setCopilotOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-[#fffdf8] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#d7d0c3] px-3 py-2">
              <div>
                <div className="text-sm font-semibold text-[#0b1c2c]">AI Copilot</div>
                <div className="text-[11px] text-[#5c6b78]">Live workspace diagnostics</div>
              </div>
              <button type="button" className="rounded p-1" onClick={() => setCopilotOpen(false)} aria-label="Close Copilot drawer">
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <CopilotPanel
                compact
                onJump={(next, extras) => {
                  onJump(next, extras)
                  setCopilotOpen(false)
                }}
              />
            </div>
          </aside>
        </div>
      ) : null}
    </div>
  )
}
