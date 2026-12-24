/**
 * Checks the web app against a running backend, with several people signed in at once.
 *
 *   (backend) npm run dev
 *   (app-src) VITE_API_BASE_URL=http://localhost:8787 npx vite build --outDir /tmp/api-dist
 *             npx vite preview --outDir /tmp/api-dist --port 5173 --host localhost
 *             node scripts/verify-api.mjs <the dev password the backend printed>
 */
import { existsSync } from 'node:fs'
import { chromium } from 'playwright-core'

const password = process.argv[2]
const app = process.env.APP_URL ?? 'http://localhost:5173/'
const chrome = [process.env.CHROME_PATH, '/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((path) => path && existsSync(path))
const browser = await chromium.launch({ executablePath: chrome })
let passed = 0
const failures = []
const check = (name, ok, detail = '') => {
  if (ok) passed += 1
  else failures.push(name)
  console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${ok ? '' : ` (${detail})`}`)
}
const problems = []

async function signIn(tenant, email, options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options })
  const page = await context.newPage()
  page.on('pageerror', (error) => problems.push(`${email}: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error' && !/fonts\.g|\/auth\/refresh|fleet\/latest/.test(message.location().url)) problems.push(`${email}: ${message.text()} ${message.location().url}`)
  })
  await page.goto(app)
  await page.getByLabel('Company ID').fill(tenant)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByTestId('product-title-header').waitFor()
  return { page, context, go: async (route) => { await page.evaluate((next) => { location.hash = `#/${next}` }, route); await page.waitForTimeout(250) } }
}

const site = { geolocation: { latitude: 32.4368, longitude: -111.2256, accuracy: 8 }, permissions: ['geolocation'] }
const boss = await signIn('sonoran', 'marisol@sonorancivil.example')
const worker = await signIn('sonoran', 'mateo@sonorancivil.example', { viewport: { width: 390, height: 844 }, ...site })
const pm = await signIn('sonoran', 'priya@sonorancivil.example')
const main = (who) => who.page.locator('main').innerText()

check('HeavyOps stays the title when signed in', (await boss.page.getByTestId('product-title-header').innerText()) === 'HeavyOps')
check('there is no role switcher, the server decides the role', (await boss.page.getByLabel('Switch role').count()) === 0 && (await worker.page.evaluate(() => location.hash)) === '#/my-day')
await pm.go('portfolio')
check('the PM sees money from the server', /\$\d{2,3},\d{3}/.test(await pm.page.getByTestId('portfolio-stats').innerText()))
await boss.go('huddle')
check('the site boss sees none', !/\$\d/.test(await main(boss)))

// Voice note on one device reaches another
await boss.page.getByLabel('Voice capture').first().click()
await boss.page.getByTestId('voice-text').fill('This is Marisol. We booked four hours on this trench and it is gonna take more like nine, all caliche. The inspector told us verbally to keep going, that is extra work')
await boss.page.getByRole('button', { name: 'Sort this note' }).click()
await boss.page.getByTestId('chip-task-update').waitFor()
check('the server reads the note', (await boss.page.getByTestId('chip-task-update').innerText()).includes('5 hrs long'))
check('no dollar estimate is shown to a site boss', !/\$\d/.test(await boss.page.getByRole('dialog').innerText()))
await boss.page.waitForTimeout(1500)
for (const group of await boss.page.getByTestId('voice-flags').locator('div.flex.flex-wrap').all().catch(() => [])) await group.getByRole('button').first().click()
await boss.page.getByTestId('chip-task-update').getByRole('button', { name: 'Accept' }).click()
await boss.page.getByRole('button', { name: 'Done' }).last().click()
await boss.page.waitForTimeout(1800)
await worker.page.reload()
await worker.page.getByTestId('product-title-header').waitFor()
await worker.page.waitForTimeout(600)
check('the session survives a reload without a new sign-in', (await worker.page.getByLabel('Password').count()) === 0)
check('the worker’s phone shows the delay', /3:00 PM/.test(await main(worker)), (await main(worker)).slice(0, 700))

// The PM turns the same note into a change order, which the server allows only after an approval
await pm.page.waitForTimeout(500)
await pm.page.reload()
await pm.page.getByTestId('draft-co').first().waitFor()
await pm.page.getByTestId('draft-co').first().click()
await pm.page.waitForTimeout(1800)
await pm.page.reload()
await pm.go('portfolio')
await pm.page.waitForTimeout(700)
check('the change order is on the server with its evidence', (await main(pm)).includes('Voice evidence'))

// Shift, photo, flag
await worker.page.getByTestId('clock-in').click()
await worker.page.getByText('Location active only while clocked in').waitFor()
check('clock-in is recorded with a location inside the site', (await worker.page.getByTestId('shift-card').innerText()).includes('inside the jobsite'))
await worker.page.getByTestId('worker-flag').click()
await worker.page.getByTestId('flag-safety').click()
await worker.page.getByTestId('flag-text').fill('Ladder is more than 25 feet from the crew')
await worker.page.getByText('Location and time will be saved').waitFor()
const jpeg = Buffer.from(await worker.page.evaluate(() => {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  canvas.getContext('2d').fillRect(0, 0, 40, 40)
  return canvas.toDataURL('image/jpeg').split(',')[1]
}), 'base64')
await worker.page.getByTestId('attach-file').first().setInputFiles({ name: 'ladder.jpg', mimeType: 'image/jpeg', buffer: jpeg })
await worker.page.getByRole('button', { name: 'ladder.jpg' }).waitFor()
await worker.page.getByTestId('flag-send').click()
await worker.page.waitForTimeout(1800)
await worker.page.getByTestId('clock-out').click()
await worker.page.getByText('Location is off').waitFor()
await boss.page.reload()
await boss.page.getByTestId('product-title-header').waitFor()
await boss.go('quality')
await boss.page.waitForTimeout(700)
const card = boss.page.locator('article', { hasText: 'Ladder is more than 25 feet' })
check('the site boss gets the flag with its location', /32\.43680, -111\.22560/.test(await card.innerText()), await card.innerText())
await card.getByRole('button', { name: 'ladder.jpg' }).click()
const picture = boss.page.getByRole('dialog').locator('img')
await picture.waitFor()
check('the photo opens from private storage on another device', await picture.evaluate((image) => image.complete || new Promise((done) => { image.onload = () => done(true); image.onerror = () => done(false) })))
await boss.page.getByLabel('Close', { exact: true }).click()

// Live update without a reload
await card.getByRole('button', { name: 'I see it' }).click()
await worker.go('quality')
await worker.page.waitForFunction(() => /Seen|Visto/.test([...document.querySelectorAll('article')].find((row) => row.textContent.includes('Ladder is more'))?.querySelector('.font-bold.text-navy:not(b)')?.textContent ?? ''), null, { timeout: 30_000 }).then(() => check('the worker sees it was seen, with no reload', true), () => check('the worker sees it was seen, with no reload', false, 'timed out'))

// Offline work is kept and sent later
await boss.go('huddle')
await boss.context.setOffline(true)
await boss.page.getByTestId('slip-tk-lay5').click()
await boss.page.getByTestId('card-tk-lay5').getByRole('button', { name: '3', exact: true }).click()
await boss.page.getByTestId('apply-delay-tk-lay5').click()
check('offline changes are counted', (await boss.page.getByTestId('sync-pill').innerText()).includes('Offline'))
await boss.context.setOffline(false)
await boss.page.waitForTimeout(3500)
await pm.page.reload()
await pm.go('huddle')
await pm.page.waitForTimeout(800)
check('and reach everyone once back online', (await pm.page.getByTestId('card-tk-lay5').innerText()).includes('6 hrs'), await pm.page.getByTestId('card-tk-lay5').innerText())

// Another company
const other = await signIn('copperstate', 'gwen@copperstate.example')
await other.go('my-week')
check('another company sees only itself', !/Marisol|JOB-0312|Ladder/.test(await other.page.locator('body').innerText()))

check('no errors on any screen', problems.length === 0, problems.slice(0, 5).join(' | '))
await browser.close()
console.log(`\n${passed} passed, ${failures.length} failed`)
process.exitCode = failures.length ? 1 : 0
