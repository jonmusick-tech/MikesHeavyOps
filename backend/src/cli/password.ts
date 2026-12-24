import { hashPassword, MIN_PASSWORD } from '../auth/passwords'
import { run, withOwner } from './owner'

/** Sets a password for an existing user and ends their sessions. The password is read from stdin, so it stays out of shell history and the process list. */
run(async () => {
  const [tenant, email] = process.argv.slice(2)
  if (!tenant || !email) throw new Error('Usage: npm run user:password -- <tenant> <email>   (type or pipe the password)')
  if (process.stdin.isTTY) console.error('Password, then Enter and Ctrl-D:')
  let password = ''
  for await (const chunk of process.stdin) password += chunk
  password = password.replace(/\r?\n$/, '')
  if (password.length < MIN_PASSWORD || password.length > 200) throw new Error(`Use ${MIN_PASSWORD} to 200 characters.`)
  const hash = await hashPassword(password)
  await withOwner(async (owner) => {
    await owner.exec('BEGIN')
    await owner.query(`SELECT set_config('app.tenant_id', $1, true)`, [tenant])
    const { rows } = await owner.query<{ id: string }>('UPDATE users SET password_hash = $3 WHERE tenant_id = $1 AND lower(email) = lower($2) RETURNING id', [tenant, email, hash])
    if (rows[0]) await owner.query('UPDATE refresh_sessions SET revoked_at = now() WHERE tenant_id = $1 AND user_id = $2 AND revoked_at IS NULL', [tenant, rows[0].id])
    await owner.exec('COMMIT')
    if (!rows[0]) throw new Error('There is no user with that email in that tenant.')
  })
  console.log('Password set. Their old sessions are signed out.')
})
