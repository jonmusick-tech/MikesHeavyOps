import { z } from 'zod'
import type { UserRole } from '../shared/types'
import type { HarnessConfig, HarnessId } from '../shared/typesOps'
import admin from './admin.json'
import pm from './pm.json'
import siteBoss from './site-boss.json'
import superintendent from './super.json'
import worker from './worker.json'

export const DEFAULT_HARNESS = { worker, 'site-boss': siteBoss, super: superintendent, pm, admin } as Record<HarnessId, HarnessConfig>

export const ROLE_HARNESS: Record<UserRole, HarnessId> = { 'Day Worker': 'worker', 'Site Boss': 'site-boss', Superintendent: 'super', 'Project Manager': 'pm', Admin: 'admin' }
export const HARNESS_RANK: Record<HarnessId, number> = { worker: 0, 'site-boss': 1, super: 2, pm: 3, admin: 4 }

const CRON_FIELD = '(?:\\*|\\d{1,2}(?:-\\d{1,2})?(?:,\\d{1,2}(?:-\\d{1,2})?)*)(?:/\\d{1,2})?'
const cron = z.string().regex(new RegExp(`^(?:on-change|${Array(5).fill(CRON_FIELD).join(' ')})$`), 'must be five cron fields or on-change')
const name = z.string().min(1).max(200)
const slug = z.string().regex(/^[a-zA-Z][\w-]{0,39}$/)

export const harnessConfigSchema = z.strictObject({
  id: z.enum(['worker', 'site-boss', 'super', 'pm', 'admin']),
  version: z.string().max(40),
  role: name,
  title: name,
  purpose: z.string().max(1000),
  direction: z.enum(['distill', 'expand']),
  languages: z.array(z.enum(['en', 'es'])).min(1).max(2),
  cadences: z.array(z.strictObject({ id: slug, label: name, cron, enabled: z.boolean() })).max(20),
  sections: z.array(z.strictObject({ id: slug, label: name, enabled: z.boolean(), limit: z.number().int().min(1).max(20) })).min(1).max(20),
  thresholds: z.record(slug, z.number().min(0).max(1e9)),
  routing: z.record(slug, z.enum(['rules', 'fast', 'reasoning'])),
  maxOutputTokens: z.number().int().min(100).max(4000),
  prompt: z.strictObject({ system: z.string().min(1).max(6000), task: z.string().min(1).max(4000) }),
})

/** The same rules the browser editor applies, so a harness it accepts is accepted here. */
export function harnessProblem(config: HarnessConfig): string | null {
  if (!/untrusted/i.test(config.prompt.system)) return 'The system prompt must keep the line that treats field data as untrusted.'
  if (!/person approves/i.test(config.prompt.system)) return 'The system prompt must keep the line that a person approves every change.'
  if (!config.sections.some((row) => row.enabled)) return 'Turn on at least one section.'
  return null
}

export function bumpVersion(version: string): string {
  const [major = 1, minor = 0] = version.split('.').map((part) => Number(part) || 0)
  return `${major}.${minor + 1}.0`
}
