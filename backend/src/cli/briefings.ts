import { runDueBriefings } from '../jobs/briefings'
import { run } from './owner'
import { start } from './runtime'

run(async () => {
  const { db, app } = await start()
  try {
    const result = await runDueBriefings(app.briefings, { onError: (tenant, error) => app.server.log.error({ tenant, name: (error as Error)?.name }, 'briefing failed') })
    app.server.log.info(result, 'briefing run finished')
    if (result.failed) process.exitCode = 1
  } finally {
    await app.server.close()
    await db.close()
  }
})
