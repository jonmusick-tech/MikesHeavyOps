/** Replaces the GitHub Pages files at the repository root with the current build and removes assets from older builds. */
import { cpSync, existsSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = resolve(app, '..')
const dist = join(app, 'dist')
if (!existsSync(join(dist, 'index.html'))) throw new Error('Run npm run build first')

rmSync(join(root, 'assets'), { recursive: true, force: true })
for (const name of readdirSync(dist)) cpSync(join(dist, name), join(root, name), { recursive: true })
console.log(`Published: ${readdirSync(join(root, 'assets')).join(', ')}`)
