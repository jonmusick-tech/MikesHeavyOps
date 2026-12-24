import { createPgDb, inspectRole } from '../db/pg'
import { run } from './owner'

/** Run with the API's own DATABASE_URL after every deploy and restore. */
run(async () => {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('Set DATABASE_URL to the login the API uses.')
  const db = createPgDb({ url, poolMax: 1, onError: () => {} })
  try {
    const { role, problems } = await inspectRole(db)
    if (problems.length) throw new Error(`Tenant isolation is NOT in force for ${role}:\n${problems.map((line) => `  ${line}`).join('\n')}`)
    console.log(`Tenant isolation is in force. ${role} is not a superuser, cannot bypass RLS, owns no tables, and sees nothing without a tenant.`)
  } finally {
    await db.close()
  }
})
