import { buildApp, type App } from '../app'
import { loadConfig, type Config } from '../config'
import { createPgDb, inspectRole } from '../db/pg'
import type { Db } from '../db/types'
import { createS3Storage } from '../evidence/s3'

export interface Runtime {
  config: Config
  db: Db
  app: App
}

/** Everything the server and the scheduled jobs share. */
export async function start(): Promise<Runtime> {
  const config = loadConfig(process.env)
  if (config.STORAGE !== 's3') throw new Error('STORAGE=memory only works with npm run dev.')
  const db = createPgDb({ url: config.DATABASE_URL, poolMax: config.DB_POOL_MAX, onError: (error) => console.error(`Database connection lost: ${error.name}`) })
  const { role, problems } = await inspectRole(db)
  if (problems.length) {
    await db.close()
    throw new Error(`Refusing to start. The database login ${role} would bypass tenant isolation: ${problems.join(', ')}.`)
  }
  const storage = createS3Storage({ bucket: config.S3_BUCKET!, region: config.S3_REGION, endpoint: config.S3_ENDPOINT, internalEndpoint: config.S3_INTERNAL_ENDPOINT, forcePathStyle: config.S3_FORCE_PATH_STYLE })
  return { config, db, app: await buildApp({ config, db, storage }) }
}
