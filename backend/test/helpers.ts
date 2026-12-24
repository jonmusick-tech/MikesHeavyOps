import { randomBytes, randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'
import type { InjectOptions } from 'fastify'
import { afterAll, afterEach, expect } from 'vitest'
import { buildApp, type App } from '../src/app'
import { loadConfig, type Config } from '../src/config'
import { migrate, type Migrator } from '../src/db/migrate'
import { createPgDb } from '../src/db/pg'
import { createPgliteDb } from '../src/db/pglite'
import type { Db } from '../src/db/types'
import { createMemoryStorage, type MemoryStorage } from '../src/evidence/memory'
import { noScanner, type AntivirusScanner } from '../src/evidence/scanner'
import { loadSeed } from '../src/seed/load'
import type { Collection, RecordValue } from '../src/workspace/schemas'

export const PASSWORD = 'Sample-Login-For-Tests-9'
export const EMAIL = {
  sonoran: { admin: 'avery@sonorancivil.example', pm: 'priya@sonorancivil.example', super: 'rita@sonorancivil.example', boss: 'marisol@sonorancivil.example', worker: 'mateo@sonorancivil.example', worker2: 'ben@sonorancivil.example' },
  copperstate: { admin: 'noel@copperstate.example', pm: 'gwen@copperstate.example', super: 'dana@copperstate.example', boss: 'ramon@copperstate.example', worker: 'hugo@copperstate.example' },
} as const

export const REAL_POSTGRES = Boolean(process.env.TEST_DATABASE_URL)

export interface Database {
  db: Db
  owner: Migrator
  close(): Promise<void>
}

export async function openDatabase(): Promise<Database> {
  const url = process.env.TEST_DATABASE_URL
  if (!url) {
    const lite = await PGlite.create()
    const owner: Migrator = { exec: (text) => lite.exec(text), query: (text, params) => lite.query(text, params) as never }
    await migrate(owner)
    return { db: createPgliteDb(lite), owner, close: () => lite.close() }
  }
  const name = `heavyops_test_${randomBytes(6).toString('hex')}`
  const admin = new pg.Client({ connectionString: url })
  await admin.connect()
  await admin.query(`CREATE DATABASE ${name} OWNER heavyops_test_owner`)
  const as = (user: string, password: string) => {
    const target = new URL(url)
    target.pathname = `/${name}`
    target.username = user
    target.password = password
    return target.toString()
  }
  const client = new pg.Client({ connectionString: as('heavyops_test_owner', 'owner-login-for-tests') })
  await client.connect()
  const owner: Migrator = { exec: (text) => client.query(text), query: (text, params) => client.query(text, params) as never }
  await migrate(owner)
  const db = createPgDb({ url: as('heavyops_app', 'app-login-for-tests'), poolMax: 12, onError: () => {} })
  return {
    db,
    owner,
    async close() {
      await db.close()
      await client.end()
      await admin.query(`DROP DATABASE ${name} WITH (FORCE)`)
      await admin.end()
    },
  }
}

export interface Reply {
  status: number
  body: any
  headers: Record<string, string | string[] | number | undefined>
}

export interface Client {
  token: string
  get(url: string): Promise<Reply>
  post(url: string, body?: unknown, headers?: Record<string, string>): Promise<Reply>
  put(url: string, body?: unknown, headers?: Record<string, string>): Promise<Reply>
  change(...changes: { collection: Collection; id: string; op?: 'upsert' | 'delete'; value?: object; baseVersion?: number }[]): Promise<Reply>
  pull(since?: number): Promise<{ version: number; full: boolean; masked: string[]; find(collection: Collection, id: string): RecordValue | undefined; ids(collection: Collection): string[]; raw: any[] }>
}

export type ProviderCall = { url: string; init: RequestInit; json: any }

/** Stands in for every provider. A test sets `handler`. Anything unexpected fails instead of reaching the network. */
export class FakeProviders {
  calls: ProviderCall[] = []
  handler: (call: ProviderCall) => Response | Promise<Response> = () => new Response('{}', { status: 503 })

  fetch = async (url: string, init: RequestInit = {}): Promise<Response> => {
    if (url.includes('/v1/forecast')) return new Response('{}', { status: 503 })
    const call = { url, init, json: typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : undefined }
    this.calls.push(call)
    return this.handler(call)
  }

  reset(): void {
    this.calls = []
  }
}

export const llmReply = (output: unknown, usage = { input_tokens: 1000, output_tokens: 200, total_tokens: 1200 }) =>
  Response.json({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: typeof output === 'string' ? output : JSON.stringify(output) }] }], usage })

export interface World extends Database {
  app: App
  config: Config
  storage: MemoryStorage
  providers: FakeProviders
  logs: string[]
  login(tenant: 'sonoran' | 'copperstate', who: 'admin' | 'pm' | 'super' | 'boss' | 'worker' | 'worker2'): Promise<Client>
  send(options: InjectOptions): Promise<Reply>
  client(token: string): Client
}

/** Worlds made inside a test close after it. Ones made in beforeAll last for the file. A stock Postgres allows 100 connections. */
const open: World[] = []
const brief: World[] = []

export async function createWorld(env: Record<string, string> = {}, options: { scanner?: AntivirusScanner } = {}): Promise<World> {
  const database = await openDatabase()
  await loadSeed(database.owner, PASSWORD)
  const config = loadConfig({
    NODE_ENV: 'test', LOG_LEVEL: 'info', DATABASE_URL: 'test', STORAGE: 'memory', AV_SCANNER: 'none', COOKIE_SECURE: 'true', CORS_ORIGINS: 'https://app.heavyops.example',
    JWT_SECRET: randomBytes(32).toString('hex'), RATE_LIMIT_IP_PER_MIN: '100000', RATE_LIMIT_AI_PER_MIN: '10000', ...env,
  })
  const storage = createMemoryStorage('http://storage.test')
  const providers = new FakeProviders()
  const logs: string[] = []
  const app = await buildApp({ config, db: database.db, storage, devStorage: storage, scanner: options.scanner ?? noScanner, fetch: providers.fetch, logStream: { write: (line) => void logs.push(line) }, wait: async () => {} })

  const send = async (request: InjectOptions): Promise<Reply> => {
    const response = await app.server.inject(request)
    let body: unknown = response.body
    try {
      body = JSON.parse(response.body)
    } catch {
      // Not JSON, for example a downloaded file.
    }
    return { status: response.statusCode, body, headers: response.headers }
  }
  const client = (token: string): Client => {
    const call = (method: 'GET' | 'POST' | 'PUT', url: string, body?: unknown, headers: Record<string, string> = {}) =>
      send({ method, url, headers: { authorization: `Bearer ${token}`, ...headers }, ...(body === undefined ? {} : { payload: body as object }) })
    return {
      token,
      get: (url) => call('GET', url),
      post: (url, body, headers) => call('POST', url, body, headers),
      put: (url, body, headers) => call('PUT', url, body, headers),
      change: (...changes) => call('POST', '/v1/workspace/changes', { changes: changes.map((row) => ({ op: 'upsert', ...row })) }),
      async pull(since = 0) {
        const { body, status } = await call('GET', `/v1/workspace?since=${since}`)
        if (status !== 200) throw new Error(`pull failed: ${JSON.stringify(body)}`)
        return {
          ...body, raw: body.records,
          find: (collection: Collection, id: string) => body.records.find((row: any) => row.collection === collection && row.id === id)?.value,
          ids: (collection: Collection) => body.records.filter((row: any) => row.collection === collection && !row.deleted).map((row: any) => row.id),
        }
      },
    }
  }
  const tokens = new Map<string, Promise<Client>>()
  const world: World = {
    ...database, app, config, storage, providers, logs, send, client,
    login(tenant, who) {
      const key = `${tenant}/${who}`
      const made = tokens.get(key) ?? (async () => {
        const email = (EMAIL[tenant] as Record<string, string>)[who]
        const { status, body } = await send({ method: 'POST', url: '/v1/auth/login', payload: { tenant, email, password: PASSWORD } })
        if (status !== 200) throw new Error(`login failed: ${JSON.stringify(body)}`)
        return client(body.accessToken)
      })()
      tokens.set(key, made)
      return made
    },
  }
  ;(expect.getState().currentTestName ? brief : open).push(world)
  return world
}

async function closeAll(worlds: World[]): Promise<void> {
  for (const world of worlds.splice(0)) {
    await world.app.server.close()
    await world.close()
  }
}

afterEach(() => closeAll(brief))
afterAll(() => closeAll(open))

export const uid = (prefix: string) => `${prefix}-${randomUUID().slice(0, 8)}`

export const geo = (extra: object = {}) => ({ latitude: 32.4368, longitude: -111.2256, accuracyM: 9, capturedAt: new Date().toISOString(), source: 'device', ...extra })

export function newFlag(id: string, extra: object = {}) {
  const at = new Date().toISOString()
  return { id, number: 'Q-900', at, jobId: 'job-marana', taskId: 'tk-lat5', kind: 'safety', severity: 'high', title: 'Bare trench', detail: 'No box in yet.', reporterId: '', reportedBy: '', reportedRole: '', ownerRole: 'Site Boss', ownerName: 'Marisol Vega', dueAt: at, status: 'new', history: [{ at, by: 'me', status: 'new', note: '' }], attachmentIds: [], voiceId: '', taskRef: '', changeOrderRef: '', geo: null, ...extra }
}

export function newVoice(id: string, extra: object = {}) {
  return {
    id, rawTranscript: 'They told us to dig around an unmarked duct bank. Four guys stood by for 3 hours.', detectedLang: 'en', pairedEnglish: 'x', pairedSpanish: 'x', pairedSource: 'glossary', timestampIso: new Date().toISOString(),
    authorId: '', authorName: '', authorRole: '', jobId: 'job-marana', taskId: 'tk-lat5', noiseScore: 0.4, engine: 'test', audioSeconds: 8, attachmentIds: [], geo: null, flags: [],
    distilledFields: [{ id: 'f1', kind: 'change-order', confidence: 0.8, values: { title: 'Unmarked utility', people: 4, hours: 3, equipmentId: '', yards: 0, amount: 900, directedBy: 'Not stated' } }],
    resolutions: [], decisions: [], ...extra,
  }
}

export function newTimecard(id: string, employeeId: string, extra: object = {}, line: object = {}) {
  return {
    id, jobId: 'job-marana', date: '2026-12-21', foreman: 'Marisol Vega', weather: 'Clear', shift: 'Day', diary: '', crewSize: 1, laborRate: 0, burdenPct: 0, equipRate: 0,
    lines: [{ id: 'l1', costCodeId: 'cc-mb-200', employeeId, laborClassId: 'lc-lab', regularHrs: 8, otHrs: 0, dtHrs: 0, equipmentId: '', equipHrs: 0, qtyInstalled: 0, laborRate: null, burdenPct: null, equipRate: null, ...line }], ...extra,
  }
}
