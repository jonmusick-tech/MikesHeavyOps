import { cp, rm } from 'node:fs/promises'
import { build } from 'esbuild'

await rm('dist', { recursive: true, force: true })
await build({
  entryPoints: {
    server: 'src/cli/server.ts',
    migrate: 'src/cli/migrate.ts',
    seed: 'src/cli/seed.ts',
    briefings: 'src/cli/briefings.ts',
    tenant: 'src/cli/tenant.ts',
    retention: 'src/cli/retention.ts',
    password: 'src/cli/password.ts',
    'verify-rls': 'src/cli/verify-rls.ts',
  },
  outdir: 'dist',
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  packages: 'external',
  sourcemap: true,
})
await cp('migrations', 'dist/migrations', { recursive: true })
