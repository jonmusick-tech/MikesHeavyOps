import { migrate } from '../db/migrate'
import { run, withOwner } from './owner'

run(() =>
  withOwner(async (owner) => {
    const applied = await migrate(owner)
    console.log(applied.length ? `Applied ${applied.join(', ')}` : 'Already up to date.')
    const password = process.env.APP_DB_PASSWORD
    if (!password) return
    // ALTER ROLE takes no parameters, so Postgres itself quotes the value.
    const { rows } = await owner.query<{ command: string }>(`SELECT format('ALTER ROLE heavyops_app LOGIN PASSWORD %L', $1::text) AS command`, [password])
    await owner.exec(rows[0].command)
    console.log('heavyops_app can log in.')
  }),
)
