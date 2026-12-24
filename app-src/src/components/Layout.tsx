import { Bot, ChevronDown, ChevronRight, Flag, Menu, Mic, Search, Truck, X } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { ROLE_HOME } from '../lib/rbac'
import { canOpen, moduleForRoute, navSections, routeInfo } from '../modules/registry'
import { usePlatform, useStore } from '../store/context'
import { USER_ROLES, type RouteId, type UserRole } from '../types'
import { CopilotPanel } from './CopilotPanel'
import { GlobalSearch, type SearchHit } from './GlobalSearch'
import { gateway } from '../services/adapters'
import { SyncPill } from './SyncPill'
import { Select } from './ui'
import { useUi } from './uiContext'

/** Screens that read the estimate or job picked in the header. */
const USES_ESTIMATE: RouteId[] = ['bid-entry', 'bid-summary']
const USES_JOB: RouteId[] = ['job-cost', 'timecard', 'production', 'diary', 'changes', 'safety']

const THUMB_ROUTES: Record<UserRole, RouteId[]> = {
  'Day Worker': ['my-day', 'quality'],
  'Site Boss': ['huddle', 'my-week'],
  Superintendent: ['my-month', 'huddle'],
  'Project Manager': ['portfolio', 'risk'],
  Admin: ['platform', 'economics'],
}

export function Layout({ route, onRoute, children }: { route: RouteId; onRoute: (route: RouteId) => void; children: ReactNode }) {
  const { state, dispatch, estimate, job, can } = useStore()
  const { index, tenant, switchTenant } = usePlatform()
  const { openVoice, openFlag, go } = useUi()
  const [open, setOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [copilotOpen, setCopilotOpen] = useState(false)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const sections = navSections(state.enabledModules, can)
  const accent = state.company.accent || '#e0a01a'
  const thumbs = THUMB_ROUTES[state.previewRole].filter((id) => canOpen(id, state.enabledModules, can))
  const spanish = state.previewRole === 'Day Worker' && state.workerLang === 'es'
  const activeSection = moduleForRoute(route)?.section

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        // Second press goes straight to the microphone.
        setSearchOpen((was) => {
          if (was) openVoice()
          return !was
        })
      }
      if (event.key === 'Escape') {
        setSearchOpen(false)
        setCopilotOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openVoice])

  const jumpHit = (hit: SearchHit) => {
    setSearchOpen(false)
    setOpen(false)
    if (hit.voice) openVoice()
    else if (hit.tenantId) switchTenant(hit.tenantId)
    else if (hit.role) dispatch({ type: 'setPreviewRole', role: hit.role })
    if (hit.role) onRoute(ROLE_HOME[hit.role])
    else if (hit.route) go(hit.route, { estimateId: hit.estimateId, jobId: hit.jobId })
  }

  const switchRole = (role: UserRole) => {
    dispatch({ type: 'setPreviewRole', role })
    onRoute(ROLE_HOME[role])
  }

  const nav = (
    <nav className="flex h-full flex-col" aria-label="Main">
      <div className="border-b border-white/10 px-4 py-4">
        <div className="flex items-center gap-2">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded text-[#1a1406]" style={{ background: accent }}>
            <Truck size={18} />
          </div>
          <div className="min-w-0">
            <div className="truncate font-[family-name:var(--font-display)] text-lg font-bold tracking-wide text-white" data-testid="product-title-sidebar">
              HeavyOps
            </div>
            <div className="truncate text-[11px] text-[#a9bccd]">Bring jobs in under budget</div>
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {sections.map((section) => {
          const shut = closed[section.id] ?? false
          return (
            <div key={section.id} className="mb-3">
              <button
                type="button"
                className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[11px] font-semibold text-[#a9bccd] hover:text-white"
                onClick={() => setClosed((prev) => ({ ...prev, [section.id]: !shut }))}
                aria-expanded={!shut}
              >
                {section.label}
                {shut ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
              </button>
              {shut && activeSection !== section.id
                ? null
                : section.modules.flatMap((mod) =>
                    mod.routes.map((item) => {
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
                          aria-current={active ? 'page' : undefined}
                          className={`mb-0.5 flex w-full items-center gap-2 rounded px-2 py-2 text-left text-[13px] ${active ? 'font-semibold text-[#1a1406]' : 'text-[#d7e2ec] hover:bg-white/10'}`}
                          style={active ? { background: accent } : undefined}
                        >
                          <Icon size={15} className="shrink-0" />
                          {item.label}
                        </button>
                      )
                    }),
                  )}
            </div>
          )
        })}
      </div>
      <div className="border-t border-white/10 px-4 py-3 text-[11px] leading-relaxed text-[#a9bccd]">
        Viewing as {state.previewRole}. Permissions are set in Platform &amp; Tenants.
      </div>
    </nav>
  )

  return (
    <div className="flex min-h-screen bg-paper">
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 bg-navy lg:block">{nav}</aside>
      {open ? (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <div className="relative h-full w-72 bg-navy">{nav}</div>
          <button type="button" className="h-full flex-1 bg-black/50" onClick={() => setOpen(false)} aria-label="Close menu" />
        </div>
      ) : null}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 border-b border-navy bg-navy-2 text-white">
          <div className="flex items-center gap-2 px-3 py-2">
            <button type="button" className="-ml-1 grid h-10 w-10 shrink-0 place-items-center rounded lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              {open ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate font-[family-name:var(--font-display)] text-base font-bold leading-tight tracking-wide" data-testid="product-title-header">
                HeavyOps
              </div>
              <label className="relative mt-0.5 inline-flex max-w-full items-center rounded text-[11px] font-semibold text-[#1a1406]" style={{ background: accent }} title="Active company. Switch client instance">
                <span className="truncate py-0.5 pl-1.5">{state.company.name || 'Company'}</span>
                <ChevronDown size={12} className="mx-1 shrink-0" />
                <select className="absolute inset-0 cursor-pointer opacity-0" value={tenant.id} onChange={(event) => switchTenant(event.target.value)} aria-label="Active company">
                  {index.tenants.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="hidden sm:block">
              <SyncPill />
            </div>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex h-9 items-center gap-2 rounded border border-white/20 px-2.5 text-[12px] text-[#d7e2ec] hover:bg-white/10"
              aria-label="Open global search"
            >
              <Search size={15} />
              <span className="hidden xl:inline">Search</span>
              <kbd className="hidden rounded bg-black/25 px-1 text-[10px] xl:inline">Ctrl K</kbd>
            </button>
            {can('page.copilot') ? (
              <button type="button" onClick={() => setCopilotOpen(true)} className="hidden h-9 items-center gap-1.5 rounded border border-white/20 px-2.5 text-[12px] font-semibold text-white hover:bg-white/10 sm:inline-flex" aria-label="Open AI Copilot">
                <Bot size={15} />
                <span className="hidden xl:inline">Copilot</span>
              </button>
            ) : null}
            <button type="button" onClick={() => openFlag()} className="hidden h-9 items-center gap-1.5 rounded border border-[#ff8f80] px-2.5 text-[13px] font-bold text-[#ffb4a9] hover:bg-white/10 sm:inline-flex" aria-label="Flag a problem">
              <Flag size={15} />
              Flag
            </button>
            <button type="button" onClick={() => openVoice()} className="hidden h-9 items-center gap-1.5 rounded px-3 text-[13px] font-bold text-[#1a1406] sm:inline-flex" style={{ background: accent }} aria-label="Voice capture">
              <Mic size={16} />
              Speak
            </button>
            {gateway ? (
              <button type="button" className="h-9 shrink-0 rounded border border-white/20 px-2.5 text-[12px] font-semibold" onClick={() => void gateway?.logout()} title={`Signed in as ${state.previewRole}`}>
                Sign out
              </button>
            ) : (
              <Select
                value={state.previewRole}
                onChange={(event) => switchRole(event.target.value as UserRole)}
                className="h-9 w-[118px] shrink-0 bg-white font-semibold sm:w-[150px]"
                aria-label="Switch role"
              >
                {USER_ROLES.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </Select>
            )}
          </div>
          {USES_ESTIMATE.includes(route) || USES_JOB.includes(route) ? (
            <div className="border-t border-white/10 px-3 py-2">
              {USES_ESTIMATE.includes(route) ? (
                <Select value={estimate?.id ?? ''} onChange={(event) => dispatch({ type: 'selectEstimate', id: event.target.value })} className="w-full bg-white sm:max-w-md" aria-label="Active estimate">
                  {state.estimates.length === 0 ? <option value="">No estimates</option> : null}
                  {state.estimates.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.number} · {row.name}
                    </option>
                  ))}
                </Select>
              ) : (
                <Select value={job?.id ?? ''} onChange={(event) => dispatch({ type: 'selectJob', id: event.target.value })} className="w-full bg-white sm:max-w-md" aria-label="Active job">
                  {state.jobs.length === 0 ? <option value="">No jobs</option> : null}
                  {state.jobs.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.number} · {row.name}
                    </option>
                  ))}
                </Select>
              )}
            </div>
          ) : null}
        </header>
        <main className="min-w-0 flex-1 p-3 pb-24 md:p-4 lg:pb-6">{children}</main>
      </div>

      <div className="no-print fixed inset-x-0 bottom-0 z-30 flex items-stretch justify-around border-t border-navy-3 bg-navy pb-[env(safe-area-inset-bottom)] text-white sm:hidden" aria-label="Quick actions">
        {thumbs.slice(0, 1).map((id) => (
          <ThumbLink key={id} route={id} active={route === id} accent={accent} spanish={spanish} onRoute={onRoute} />
        ))}
        <button type="button" onClick={() => openFlag()} className="flex min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-bold text-[#ffb4a9]" aria-label="Flag a problem">
          <Flag size={20} />
          {spanish ? 'Reportar' : 'Flag'}
        </button>
        <button type="button" onClick={() => openVoice()} className="flex min-w-[76px] flex-col items-center justify-end pb-1.5 text-[11px] font-bold" aria-label="Voice capture">
          <span className="-mt-5 mb-0.5 grid h-14 w-14 place-items-center rounded-full border-4 border-navy text-[#1a1406]" style={{ background: accent }}>
            <Mic size={24} />
          </span>
          {spanish ? 'Hablar' : 'Speak'}
        </button>
        {thumbs.slice(1, 2).map((id) => (
          <ThumbLink key={id} route={id} active={route === id} accent={accent} spanish={spanish} onRoute={onRoute} />
        ))}
        <button type="button" onClick={() => setOpen(true)} className="flex min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold text-[#d7e2ec]">
          <Menu size={20} />
          {spanish ? 'Menú' : 'Menu'}
        </button>
      </div>

      {searchOpen ? <GlobalSearch onClose={() => setSearchOpen(false)} onJump={jumpHit} /> : null}

      {copilotOpen ? (
        <div className="copilot-drawer no-print fixed inset-0 z-50">
          <button type="button" className="absolute inset-0 bg-black/40" aria-label="Close Copilot" onClick={() => setCopilotOpen(false)} />
          <aside className="absolute inset-y-0 right-0 flex w-full max-w-md flex-col bg-panel shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-3 py-2">
              <div>
                <div className="text-sm font-semibold text-navy">AI Copilot</div>
                <div className="text-[11px] text-muted">Answers from the live records in this workspace</div>
              </div>
              <button type="button" className="grid h-10 w-10 place-items-center rounded" onClick={() => setCopilotOpen(false)} aria-label="Close Copilot drawer">
                <X size={18} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              <CopilotPanel
                compact
                onJump={(next, extras) => {
                  go(next, extras)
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

const THUMB_LABEL: Partial<Record<RouteId, string>> = { portfolio: 'Portfolio', platform: 'Platform', huddle: 'Huddle', risk: 'Risk', quality: 'Quality', economics: 'Costs' }
const THUMB_ES: Partial<Record<RouteId, string>> = { 'my-day': 'Mi día', quality: 'Calidad' }

function ThumbLink({ route, active, accent, spanish, onRoute }: { route: RouteId; active: boolean; accent: string; spanish: boolean; onRoute: (route: RouteId) => void }) {
  const info = routeInfo(route)
  if (!info) return null
  const Icon = info.icon
  return (
    <button type="button" onClick={() => onRoute(route)} aria-current={active ? 'page' : undefined} className="flex min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold" style={{ color: active ? accent : '#d7e2ec' }}>
      <Icon size={20} />
      {(spanish ? THUMB_ES[route] : undefined) ?? THUMB_LABEL[route] ?? info.label}
    </button>
  )
}
