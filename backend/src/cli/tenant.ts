import { MIN_PASSWORD } from '../auth/passwords'
import { loadSeed } from '../seed/load'
import { newTenant } from '../seed/newTenant'
import { readPassword, run, withOwner } from './owner'

/** Creates a client company with one Admin and nothing else. The Admin adds everyone else in the app. */
run(async () => {
  const [id, name, timezone, adminEmail, adminName] = process.argv.slice(2)
  if (!adminName) throw new Error('Usage: npm run tenant:create -- <company-id> "<Company name>" <time zone> <admin email> "<Admin name>"   (type or pipe the password)')
  const tenant = newTenant({ id, name, timezone, adminEmail, adminName })
  const password = await readPassword(MIN_PASSWORD)
  const added = await withOwner((owner) => loadSeed(owner, password, [tenant]))
  if (!added.length) throw new Error(`There is already a company with the ID ${tenant.id}. Nothing changed.`)
  console.log(`Created ${tenant.name}. Sign in with company ID ${tenant.id} and ${adminEmail}.`)
})
