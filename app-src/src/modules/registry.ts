import {
  BarChart3,
  Binoculars,
  BookOpen,
  Bot,
  Building2,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  Coins,
  CloudSun,
  Database,
  FileSpreadsheet,
  Flag,
  Gauge,
  HardHat,
  LayoutDashboard,
  MapPin,
  Mic,
  Newspaper,
  NotebookPen,
  Radar,
  Scissors,
  Settings,
  Shield,
  SlidersHorizontal,
  Sun,
  Timer,
  TrendingUp,
  Users,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { ModuleSectionId, ModuleStatus, RouteId } from '../types'
import type { Capability } from '../typesOps'

export interface ModuleRoute {
  id: RouteId
  label: string
  icon: LucideIcon
  /** Permission that opens this screen. */
  cap: Capability
}

export interface AppModule {
  id: string
  section: ModuleSectionId
  label: string
  shortLabel: string
  description: string
  status: ModuleStatus
  toggleable: boolean
  defaultEnabled: boolean
  routes: ModuleRoute[]
}

export const MODULE_SECTIONS: { id: ModuleSectionId; label: string }[] = [
  { id: 'perspectives', label: 'Crew & Schedule' },
  { id: 'profit', label: 'Profit Guard' },
  { id: 'operations', label: 'Estimating & Job Records' },
  { id: 'fleet', label: 'Fleet & Compliance' },
  { id: 'intelligence', label: 'Intelligence' },
  { id: 'admin', label: 'Company & Admin' },
]

export const MODULE_REGISTRY: AppModule[] = [
  {
    id: 'perspectives',
    section: 'perspectives',
    label: 'Role views',
    shortLabel: 'Views',
    description: 'My Day, Daily Huddle, My Week, 30-day lookahead, and portfolio margin. Each role lands on its own.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [
      { id: 'my-day', label: 'My Day', icon: Sun, cap: 'page.myday' },
      { id: 'huddle', label: 'Daily Huddle', icon: UsersRound, cap: 'page.huddle' },
      { id: 'my-week', label: 'My Week', icon: CalendarDays, cap: 'page.week' },
      { id: 'my-month', label: 'My Month', icon: CalendarRange, cap: 'page.month' },
      { id: 'portfolio', label: 'Portfolio & Margin', icon: TrendingUp, cap: 'page.portfolio' },
    ],
  },
  {
    id: 'voice',
    section: 'perspectives',
    label: 'Voice evidence',
    shortLabel: 'Voice',
    description: 'Every voice note with its original words, English and Spanish text, flags, and decisions.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [{ id: 'voice-log', label: 'Voice Evidence Log', icon: Mic, cap: 'page.voicelog' }],
  },
  {
    id: 'quality',
    section: 'perspectives',
    label: 'Quality flags',
    shortLabel: 'Quality',
    description: 'Hazards, wrong specs, defects, and rework raised by anyone, with an owner and a clock on each.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [{ id: 'quality', label: 'Quality Flags', icon: Flag, cap: 'do.flag' }],
  },
  {
    id: 'briefings',
    section: 'perspectives',
    label: 'Briefings',
    shortLabel: 'Briefings',
    description: 'Scheduled summaries written for each role from the live board.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [{ id: 'briefings', label: 'Briefings', icon: Newspaper, cap: 'do.flag' }],
  },
  {
    id: 'risk-radar',
    section: 'profit',
    label: 'Risk radar',
    shortLabel: 'Risk',
    description: 'Scored register of locates, permits, deliveries, certifications, fatigue, unpaid changes, and burn anomalies.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'risk', label: 'Risk Radar', icon: Radar, cap: 'page.risk' }],
  },
  {
    id: 'optimizers',
    section: 'profit',
    label: 'Optimizers',
    shortLabel: 'Optimizers',
    description: 'Machine fit, cut stock, weather windows, and crew-load recovery, each priced in dollars.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [
      { id: 'takt', label: 'Machine Fit & Takt', icon: Gauge, cap: 'page.optimizers' },
      { id: 'cut-stock', label: 'Pipe & Rebar Cuts', icon: Scissors, cap: 'page.optimizers' },
      { id: 'weather', label: 'Weather & Cure', icon: CloudSun, cap: 'page.optimizers' },
      { id: 'crew-load', label: 'Overtime & Crew Load', icon: Timer, cap: 'page.optimizers' },
    ],
  },
  {
    id: 'telematics',
    section: 'profit',
    label: 'GPS & yard readiness',
    shortLabel: 'GPS',
    description: 'Fleet map, idle cost, geofence times, service lockouts, and haul-ticket checks. Demo telemetry is simulated.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'telemetry', label: 'Fleet GPS & Yard', icon: MapPin, cap: 'page.fleet' }],
  },
  {
    id: 'dashboard',
    section: 'operations',
    label: 'Executive Dashboard',
    shortLabel: 'Dashboard',
    description: 'Company-wide bid pipeline, job cost, fleet, and safety snapshot.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [{ id: 'overview', label: 'Executive Dashboard', icon: LayoutDashboard, cap: 'see.margin' }],
  },
  {
    id: 'heavybid',
    section: 'operations',
    label: 'HeavyBid (Estimating)',
    shortLabel: 'HeavyBid',
    description: 'Estimate entry, bid items, markup, bid spread, and convert-to-job.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [
      { id: 'bid-entry', label: 'Estimate Entry', icon: FileSpreadsheet, cap: 'page.estimating' },
      { id: 'bid-summary', label: 'Bid Summary & Markup', icon: BarChart3, cap: 'page.estimating' },
    ],
  },
  {
    id: 'heavyjob',
    section: 'operations',
    label: 'HeavyJob (Field & Costing)',
    shortLabel: 'HeavyJob',
    description: 'Job costing, foreman timecards, production, diary, T&M, and change orders.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [
      { id: 'job-cost', label: 'Job Costing', icon: ClipboardList, cap: 'page.jobcost' },
      { id: 'timecard', label: 'Foreman Timecard', icon: HardHat, cap: 'page.field' },
      { id: 'production', label: 'Production History', icon: Binoculars, cap: 'page.production' },
      { id: 'diary', label: 'Daily Diary / T&M', icon: NotebookPen, cap: 'page.field' },
      { id: 'changes', label: 'Change Orders', icon: FileSpreadsheet, cap: 'page.changes' },
    ],
  },
  {
    id: 'dispatch',
    section: 'operations',
    label: 'Resource Planner (Dispatch)',
    shortLabel: 'Dispatch',
    description: 'Daily and weekly crew and equipment dispatch with conflict detection.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'dispatch', label: 'Resource Planner', icon: Users, cap: 'page.dispatch' }],
  },
  {
    id: 'equipment360',
    section: 'fleet',
    label: 'Equipment360',
    shortLabel: 'Fleet',
    description: 'Fleet roster, meters, fuel, PM, and shop work orders.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'fleet', label: 'Equipment360', icon: Wrench, cap: 'page.fleet' }],
  },
  {
    id: 'safety',
    section: 'fleet',
    label: 'HCSS Safety',
    shortLabel: 'Safety',
    description: 'JHAs, pre-trip inspections, toolbox talks, and incident reports.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'safety', label: 'HCSS Safety', icon: Shield, cap: 'page.safety' }],
  },
  {
    id: 'copilot',
    section: 'intelligence',
    label: 'HeavyOps AI Copilot',
    shortLabel: 'Copilot',
    description: 'Live bid, job-cost, dispatch, and fleet diagnostics with grounded Q&A.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'copilot', label: 'AI Copilot', icon: Bot, cap: 'page.copilot' }],
  },
  {
    id: 'rate-book',
    section: 'admin',
    label: 'Rate Book',
    shortLabel: 'Rate Book',
    description: 'Labor, equipment, material, and subcontract rates used by estimates and time cards.',
    status: 'active',
    toggleable: true,
    defaultEnabled: true,
    routes: [{ id: 'rate-book', label: 'Rate Book', icon: BookOpen, cap: 'page.ratebook' }],
  },
  {
    id: 'platform',
    section: 'admin',
    label: 'Platform & Tenants',
    shortLabel: 'Platform',
    description: 'Client instances, new-client setup, permissions, audit log, snapshots, and the scaling plan.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [
      { id: 'platform', label: 'Platform & Tenants', icon: Building2, cap: 'do.admin' },
      { id: 'economics', label: 'Unit Economics', icon: Coins, cap: 'do.admin' },
      { id: 'harness', label: 'AI Harness Config', icon: SlidersHorizontal, cap: 'do.admin' },
    ],
  },
  {
    id: 'admin',
    section: 'admin',
    label: 'Admin & Accounts',
    shortLabel: 'Admin',
    description: 'Users, roles, company profile, module catalog, AI readiness, and backups.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [
      { id: 'admin', label: 'Admin & Accounts', icon: Settings, cap: 'do.admin' },
      { id: 'data-tools', label: 'Data & Backup', icon: Database, cap: 'do.admin' },
    ],
  },
  {
    id: 'change-pay',
    section: 'operations',
    label: 'Change Orders & Pay Apps',
    shortLabel: 'Pay Apps',
    description: 'Owner pay applications, retainage, and billed-to-date tracking.',
    status: 'planned',
    toggleable: false,
    defaultEnabled: false,
    routes: [],
  },
  {
    id: 'takeoff',
    section: 'operations',
    label: 'Plan & Quantity Takeoff',
    shortLabel: 'Takeoff',
    description: 'Plan-sheet quantity takeoff feeding HeavyBid items.',
    status: 'planned',
    toggleable: false,
    defaultEnabled: false,
    routes: [],
  },
  {
    id: 'sub-portal',
    section: 'operations',
    label: 'Subcontractor Portal',
    shortLabel: 'Subs',
    description: 'Invite subs, collect quotes, and track subcontract commitments.',
    status: 'planned',
    toggleable: false,
    defaultEnabled: false,
    routes: [],
  },
  {
    id: 'erp-sync',
    section: 'admin',
    label: 'Accounting / ERP Sync (QuickBooks / Foundation / Viewpoint)',
    shortLabel: 'ERP Sync',
    description: 'Post job cost, payroll, and AP into the company accounting system.',
    status: 'planned',
    toggleable: false,
    defaultEnabled: false,
    routes: [],
  },
]

export const ALL_ROUTE_IDS: RouteId[] = MODULE_REGISTRY.flatMap((mod) => mod.routes.map((route) => route.id))

export function defaultEnabledModules(): Record<string, boolean> {
  return Object.fromEntries(MODULE_REGISTRY.map((mod) => [mod.id, mod.defaultEnabled]))
}

export function moduleForRoute(route: RouteId): AppModule | undefined {
  return MODULE_REGISTRY.find((mod) => mod.routes.some((item) => item.id === route))
}

export function isModuleEnabled(moduleId: string, enabled: Record<string, boolean> | undefined): boolean {
  const mod = MODULE_REGISTRY.find((row) => row.id === moduleId)
  if (!mod) return false
  if (mod.status === 'planned') return false
  if (!mod.toggleable) return true
  return enabled?.[moduleId] ?? mod.defaultEnabled
}

export function isRouteEnabled(route: RouteId, enabled: Record<string, boolean> | undefined): boolean {
  const mod = moduleForRoute(route)
  if (!mod) return false
  return isModuleEnabled(mod.id, enabled)
}

export function routeInfo(route: RouteId): ModuleRoute | undefined {
  return moduleForRoute(route)?.routes.find((item) => item.id === route)
}

type Can = (cap: Capability) => boolean

export function canOpen(route: RouteId, enabled: Record<string, boolean> | undefined, can: Can): boolean {
  const info = routeInfo(route)
  return Boolean(info && can(info.cap) && isRouteEnabled(route, enabled))
}

export function navSections(enabled: Record<string, boolean> | undefined, can: Can) {
  return MODULE_SECTIONS.map((section) => ({
    ...section,
    modules: MODULE_REGISTRY.filter((mod) => mod.section === section.id && mod.status === 'active' && isModuleEnabled(mod.id, enabled))
      .map((mod) => ({ ...mod, routes: mod.routes.filter((route) => can(route.cap)) }))
      .filter((mod) => mod.routes.length > 0),
  })).filter((section) => section.modules.length > 0)
}
