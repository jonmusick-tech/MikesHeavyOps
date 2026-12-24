import { randomBytes } from 'node:crypto'
import { loadSeed } from '../seed/load'
import { run, withOwner } from './owner'

run(async () => {
  if ((process.env.NODE_ENV ?? 'production') === 'production') throw new Error('Refusing to seed: NODE_ENV is production or not set. Sample tenants do not belong there.')
  const password = process.env.SEED_PASSWORD ?? randomBytes(12).toString('base64url')
  const added = await withOwner((owner) => loadSeed(owner, password))
  console.log(added.length ? `Added ${added.join(', ')}. Every sample login uses the password: ${password}` : 'The sample tenants are already there. Nothing changed.')
})
