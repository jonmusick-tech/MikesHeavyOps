import { createPgDb } from '../db/pg'
import { runRetention } from '../jobs/retention'
import { run } from './owner'

run(async () => {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('Set DATABASE_URL to the login the API uses.')
  const db = createPgDb({ url, poolMax: 2, onError: () => {} })
  try {
    const { erased, failed } = await runRetention(db, (tenant, error) => console.error(`${tenant}: ${(error as Error)?.name}`))
    console.log(`Erased ${erased} old positions.${failed ? ` ${failed} tenants failed.` : ''}`)
    if (failed) process.exitCode = 1
  } finally {
    await db.close()
  }
})
