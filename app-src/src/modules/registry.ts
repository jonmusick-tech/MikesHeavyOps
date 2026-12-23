import {
  BarChart3,
  Binoculars,
  BookOpen,
  Bot,
  ClipboardList,
  Database,
  FileSpreadsheet,
  HardHat,
  LayoutDashboard,
  NotebookPen,
  Settings,
  Shield,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import type { ModuleSectionId, ModuleStatus, RouteId, UserRole } from '../types'

export interface ModuleRoute {
  id: RouteId
  label: string
  icon: LucideIcon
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
  roles: UserRole[]
}

export const MODULE_SECTIONS: { id: ModuleSectionId; label: string }[] = [
  { id: 'operations', label: 'Operations' },
  { id: 'fleet', label: 'Fleet & Compliance' },
  { id: 'intelligence', label: 'Intelligence' },
  { id: 'admin', label: 'Company & Admin' },
]

const ALL_ROLES: UserRole[] = ['Owner / Admin', 'Chief Estimator', 'Superintendent', 'Fleet Manager', 'Safety Officer']

export const MODULE_REGISTRY: AppModule[] = [
  {
    id: 'dashboard',
    section: 'operations',
    label: 'Executive Dashboard',
    shortLabel: 'Dashboard',
    description: 'Company-wide bid pipeline, job cost, fleet, and safety snapshot.',
    status: 'active',
    toggleable: false,
    defaultEnabled: true,
    routes: [{ id: 'overview', label: 'Executive Dashboard', icon: LayoutDashboard }],
    roles: ALL_ROLES,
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
      { id: 'bid-entry', label: 'Estimate Entry', icon: FileSpreadsheet },
      { id: 'bid-summary', label: 'Bid Summary & Markup', icon: BarChart3 },
    ],
    roles: ['Owner / Admin', 'Chief Estimator'],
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
      { id: 'job-cost', label: 'Job Costing', icon: ClipboardList },
      { id: 'timecard', label: 'Foreman Timecard', icon: HardHat },
      { id: 'production', label: 'Production History', icon: Binoculars },
      { id: 'diary', label: 'Daily Diary / T&M', icon: NotebookPen },
      { id: 'changes', label: 'Change Orders', icon: FileSpreadsheet },
    ],
    roles: ['Owner / Admin', 'Superintendent'],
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
    routes: [{ id: 'dispatch', label: 'Resource Planner', icon: Users }],
    roles: ['Owner / Admin', 'Superintendent', 'Fleet Manager'],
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
    routes: [{ id: 'fleet', label: 'Equipment360', icon: Wrench }],
    roles: ['Owner / Admin', 'Fleet Manager', 'Safety Officer'],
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
    routes: [{ id: 'safety', label: 'HCSS Safety', icon: Shield }],
    roles: ['Owner / Admin', 'Superintendent', 'Safety Officer'],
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
    routes: [{ id: 'copilot', label: 'AI Copilot', icon: Bot }],
    roles: ALL_ROLES,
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
    routes: [{ id: 'rate-book', label: 'Rate Book', icon: BookOpen }],
    roles: ['Owner / Admin', 'Chief Estimator'],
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
      { id: 'admin', label: 'Admin & Accounts', icon: Settings },
      { id: 'data-tools', label: 'Data & Backup', icon: Database },
    ],
    roles: ['Owner / Admin'],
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
    roles: ['Owner / Admin', 'Superintendent'],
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
    roles: ['Owner / Admin', 'Chief Estimator'],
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
    roles: ['Owner / Admin', 'Chief Estimator'],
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
    roles: ['Owner / Admin'],
  },
  {
    id: 'telematics',
    section: 'fleet',
    label: 'GPS & Telematics',
    shortLabel: 'Telematics',
    description: 'Live equipment location, idle time, and meter sync from OEM feeds.',
    status: 'planned',
    toggleable: false,
    defaultEnabled: false,
    routes: [],
    roles: ['Owner / Admin', 'Fleet Manager'],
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

export function navSections(enabled: Record<string, boolean> | undefined) {
  return MODULE_SECTIONS.map((section) => ({
    ...section,
    modules: MODULE_REGISTRY.filter(
      (mod) => mod.section === section.id && mod.status === 'active' && isModuleEnabled(mod.id, enabled),
    ),
  })).filter((section) => section.modules.length > 0)
}

export function roleSeesModule(role: UserRole, mod: AppModule): boolean {
  if (role === 'Owner / Admin') return true
  return mod.roles.includes(role)
}
