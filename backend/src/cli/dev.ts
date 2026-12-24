import { randomBytes } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { buildApp } from '../app'
import { warmPasswords } from '../auth/passwords'
import { loadConfig } from '../config'
import { migrate } from '../db/migrate'
import { createPgliteDb } from '../db/pglite'
import { createMemoryStorage } from '../evidence/memory'
import { loadSeed } from '../seed/load'
import { seedTenants } from '../seed/tenants'
import { run } from './owner'

const DEV_PASSWORD = 'Copper-Trench-4471'

/** A working API with nothing installed. Postgres runs inside this process and everything is gone when it stops. */
run(async () => {
  if (process.env.NODE_ENV === 'production') throw new Error('npm run dev does not run with NODE_ENV=production.')
  const port = process.env.PORT ?? '8787'
  const config = loadConfig({
    HOST: '127.0.0.1',
    CORS_ORIGINS: 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173',
    AV_SCANNER: 'none',
    ...process.env,
    NODE_ENV: 'development',
    PORT: port,
    DATABASE_URL: 'pglite://memory',
    STORAGE: 'memory',
    COOKIE_SECURE: 'false',
    JWT_SECRET: randomBytes(32).toString('hex'),
  })
  const lite = await PGlite.create()
  const owner = { exec: (text: string) => lite.exec(text), query: <T>(text: string, params?: unknown[]) => lite.query<T>(text, params) }
  await migrate(owner)
  await loadSeed(owner, DEV_PASSWORD)
  const db = createPgliteDb(lite)
  const storage = createMemoryStorage(process.env.DEV_PUBLIC_URL ?? `http://localhost:${port}`)
  const { server } = await buildApp({ config, db, storage, devStorage: storage })
  await warmPasswords()
  await server.listen({ host: config.HOST, port: config.PORT })

  const lines = seedTenants().flatMap((tenant) => ['', `  ${tenant.name}   tenant: ${tenant.id}`, ...tenant.users.map((row) => `    ${row.role.padEnd(16)} ${row.email}`)])
  console.log(['', '*** DEV MODE. In-process Postgres and storage, throwaway secrets, no virus scan. Data is lost on exit. ***', `API       http://localhost:${port}/v1`, `AI        ${config.XAI_API_KEY ? 'xAI key found, real calls cost money' : 'no key, so rules only'}`, `Password  ${DEV_PASSWORD}   (every login)`, ...lines, ''].join('\n'))

  const stop = () => {
    void server.close().then(() => db.close()).then(() => process.exit(0))
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
})
