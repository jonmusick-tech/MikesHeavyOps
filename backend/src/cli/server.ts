import { warmPasswords } from '../auth/passwords'
import { run } from './owner'
import { start } from './runtime'

/** How long /readyz answers 503 before the socket closes, so a load balancer has time to notice. */
const DRAIN_MS = 5_000
const HARD_STOP_MS = 25_000

run(async () => {
  const { config, db, app } = await start()
  await warmPasswords()
  await app.server.listen({ host: config.HOST, port: config.PORT })

  let stopping = false
  const stop = (signal: string) => {
    if (stopping) return
    stopping = true
    app.server.log.info({ signal }, 'shutting down')
    app.drain()
    setTimeout(() => process.exit(1), HARD_STOP_MS).unref()
    setTimeout(async () => {
      await app.server.close()
      await db.close()
    }, config.NODE_ENV === 'production' ? DRAIN_MS : 0)
  }
  process.on('SIGTERM', () => stop('SIGTERM'))
  process.on('SIGINT', () => stop('SIGINT'))
})
