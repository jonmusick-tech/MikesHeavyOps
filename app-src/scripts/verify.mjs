/**
 * End-to-end check of the built site in headless Chrome, served the way GitHub Pages serves it.
 *
 *   npm run build && npm run verify                 check dist/
 *   npm run verify -- --root ..                     check the published files at the repository root
 *   npm run verify -- --shots /tmp/shots            also save a screenshot of every screen
 *   npm run verify -- --video /tmp/video            also record both runs, slowed down enough to watch
 *
 * Chrome is found at CHROME_PATH or the usual Linux locations.
 */
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null)
const root = resolve(app, flag('--root') ?? 'dist')
const shots = flag('--shots')
const video = flag('--video')
for (const dir of [shots, video]) if (dir) mkdirSync(dir, { recursive: true })

const BASE = '/MikesHeavyOps/'
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' }
const server = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://local')
  const file = join(root, pathname.startsWith(BASE) ? pathname.slice(BASE.length) || 'index.html' : '\0')
  if (!pathname.startsWith(BASE) || !file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
    response.writeHead(404).end()
    return
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file))
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const url = `http://127.0.0.1:${server.address().port}${BASE}`

const chrome = [process.env.CHROME_PATH, '/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((path) => path && existsSync(path))
const browser = await chromium.launch({ executablePath: chrome })

let passed = 0
const failures = []
const check = (name, ok, detail = '') => {
  if (ok) passed += 1
  else failures.push(`${name}${detail ? `: ${detail}` : ''}`)
  console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${ok || !detail ? '' : ` (${detail})`}`)
}

const OVERLAY = `(() => {
  if (window.top !== window) return
  const start = () => {
    const dot = document.createElement('div')
    dot.style.cssText = 'position:fixed;z-index:99999;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:#e0a01acc;border:3px solid #0b1c2c;pointer-events:none;left:-50px;top:-50px;transition:transform .12s'
    const key = document.createElement('div')
    key.style.cssText = 'position:fixed;z-index:99999;left:50%;bottom:110px;transform:translateX(-50%);padding:8px 16px;border-radius:8px;background:#0b1c2c;color:#fff;font:700 18px sans-serif;pointer-events:none;opacity:0;transition:opacity .2s'
    document.body.append(dot, key)
    addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px' }, true)
    addEventListener('mousedown', () => { dot.style.transform = 'scale(.6)'; setTimeout(() => (dot.style.transform = ''), 160) }, true)
    let timer
    addEventListener('keydown', (e) => {
      if (e.target?.type === 'password' || (e.key.length === 1 && !e.ctrlKey && !e.metaKey)) return
      key.textContent = (e.ctrlKey ? 'Ctrl + ' : '') + (e.key.length === 1 ? e.key.toUpperCase() : e.key); key.style.opacity = 1
      clearTimeout(timer); timer = setTimeout(() => (key.style.opacity = 0), 1000)
    }, true)
  }
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', start) : start()
})()`

/** A valid 32x32 JPEG with an EXIF block, made in the page so the test carries no binary file. */
async function photo(page) {
  const data = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 320
    const g = canvas.getContext('2d')
    g.fillStyle = '#8a6b3d'; g.fillRect(0, 0, 320, 320)
    g.fillStyle = '#3b2f1c'; g.fillRect(90, 0, 140, 320)
    g.fillStyle = '#e0a01a'; g.fillRect(80, 60, 14, 220)
    return canvas.toDataURL('image/jpeg').split(',')[1]
  })
  const jpeg = Buffer.from(data, 'base64')
  const exif = Buffer.from('Exif\0\0GPSLatitude 32.4367', 'latin1')
  const head = Buffer.from([0xff, 0xe1, 0, exif.length + 2])
  return Buffer.concat([jpeg.subarray(0, 2), head, exif, jpeg.subarray(2)])
}

async function session(name, viewport, body) {
  console.log(`\n${name}, ${viewport.width}x${viewport.height}`)
  const mobile = viewport.width < 500
  const context = await browser.newContext({
    viewport, isMobile: mobile, hasTouch: mobile, acceptDownloads: true,
    ...(video ? { recordVideo: { dir: join(video, 'raw'), size: viewport } } : {}),
  })
  if (video) await context.addInitScript(OVERLAY)
  const page = await context.newPage()
  const problems = []
  let offline = false
  page.on('pageerror', (error) => problems.push(`page error: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return
    // The forecast host and fonts are other people's servers. The app has to cope with them failing, and that is checked on its own.
    if (offline || /open-meteo|fonts\.g/.test(message.location().url)) return
    problems.push(`${message.type()}: ${message.text()} ${message.location().url}`)
  })
  page.on('response', (response) => {
    if (response.status() >= 400 && response.url().startsWith(url)) problems.push(`${response.status()} ${response.url()}`)
  })
  page.on('dialog', (dialog) => void dialog.accept())
  const beat = (ms = 700) => page.waitForTimeout(video ? ms : 60)
  const tools = {
    page, context, beat, mobile,
    setOffline: async (value) => { offline = value || offline; await context.setOffline(value) },
    tap: async (target) => {
      const item = typeof target === 'string' ? page.getByTestId(target).first() : target
      await item.scrollIntoViewIfNeeded()
      if (video) await item.hover({ force: true })
      await beat(350)
      await item.click()
      await beat(450)
    },
    role: async (value) => { await page.getByLabel('Switch role').selectOption(value); await beat() },
    go: async (route) => { await page.evaluate((next) => { location.hash = `#/${next}` }, route); await page.waitForTimeout(150); await beat(500) },
    text: (id) => page.getByTestId(id).first().innerText(),
    stored: (tenant) => page.evaluate((id) => JSON.parse(localStorage.getItem(`heavyops:tenant:${id}:state`)), tenant),
    noOverflow: async (label) => {
      const size = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
      check(`${label} fits the screen`, size[0] <= size[1], size.join(' > '))
    },
  }
  await page.goto(url)
  await page.getByTestId('product-title-header').waitFor()
  await body(tools)
  check('no console errors, page errors, or 404s', problems.length === 0, problems.slice(0, 4).join(' | '))
  const clip = page.video()
  await context.close()
  if (video && clip) renameSync(await clip.path(), join(video, `heavyops-${name.toLowerCase().replace(/\W+/g, '-')}.webm`))
}

const HOME = { 'Day Worker': 'my-day', 'Site Boss': 'huddle', Superintendent: 'my-month', 'Project Manager': 'portfolio', Admin: 'platform' }
const SCREENS = {
  'Day Worker': ['my-day', 'quality', 'briefings'],
  'Site Boss': ['huddle', 'my-week', 'voice-log'],
  Superintendent: ['my-month', 'risk', 'weather'],
  'Project Manager': ['portfolio', 'takt', 'cut-stock', 'crew-load', 'telemetry', 'overview', 'bid-entry', 'bid-summary', 'job-cost', 'timecard', 'production', 'diary', 'changes', 'dispatch', 'fleet', 'safety', 'rate-book', 'copilot'],
  Admin: ['platform', 'economics', 'harness', 'admin', 'data-tools'],
}

async function everyScreen({ page, role, go, noOverflow, mobile }) {
  for (const [name, routes] of Object.entries(SCREENS)) {
    await role(name)
    check(`${name} lands on ${HOME[name]}`, (await page.evaluate(() => location.hash)) === `#/${HOME[name]}`)
    for (const route of routes) {
      await go(route)
      const main = await page.locator('main').innerText()
      check(`${route} opens for ${name}`, (await page.evaluate(() => location.hash)) === `#/${route}` && main.length > 60)
      await noOverflow(route)
      if (shots) await page.screenshot({ path: join(shots, `${mobile ? 'mobile' : 'desktop'}-${route}.png`), fullPage: true })
    }
  }
}

await session('Desktop tour', { width: 1440, height: 900 }, async (t) => {
  const { page, tap, role, go, text, stored, beat } = t

  check('HeavyOps is the sidebar title', (await text('product-title-sidebar')) === 'HeavyOps')
  check('HeavyOps is the header title', (await text('product-title-header')) === 'HeavyOps')
  check('company name is a badge, not the title', await page.getByLabel('Active company').isVisible())
  check('money story on the first screen', /\$\d/.test(await text('portfolio-stats')))
  const bookedBefore = await text('portfolio-stats')
  await beat(1500)

  // Voice: noisy note, flags, confirm, post
  await page.keyboard.press('Control+k')
  await page.getByRole('textbox', { name: 'Global search' }).waitFor()
  await page.keyboard.press('Control+k')
  await page.getByTestId('demo-caliche').waitFor()
  check('Ctrl K twice opens voice capture', true)
  await tap('demo-caliche')
  await page.getByTestId('raw-transcript').waitFor()
  const raw = await text('raw-transcript')
  check('raw transcript keeps the misheard word', raw.includes('clutch') && raw.includes('(caliche)'))
  const accept = page.getByTestId('chip-equipment-assign').getByRole('button', { name: 'Accept' })
  check('an uncertain entry cannot post before it is confirmed', await accept.isDisabled())
  await beat(1500)
  for (const button of await page.getByTestId('voice-flags').locator('div.flex.flex-wrap').all()) await tap(button.getByRole('button').first())
  await tap(page.getByTestId('chip-task-update').getByRole('button', { name: 'Accept' }))
  await tap(accept)
  let data = await stored('sonoran')
  const trench = data.tasks.find((row) => row.id === 'tk-lat5')
  check('voice posts a 5-hour delay to the live task', trench.delayHrs === 5 && trench.status === 'delayed', JSON.stringify([trench.delayHrs, trench.status]))
  check('voice swaps the machine on the live task', trench.equipmentIds.includes('eq-336'))
  const note = data.voiceLog[data.voiceLog.length - 1]
  check('stored transcript is verbatim, with both languages and a time', note.rawTranscript.includes('dying in this clutch') && note.pairedEnglish.includes('caliche') && note.pairedSpanish.includes('zanja') && Boolean(note.timestampIso))
  check('decisions are appended beside the original proposal', note.decisions.length === 2 && note.resolutions.length >= 2)
  await tap(page.getByRole('button', { name: 'Done' }))

  // Huddle ripple and who sees it
  await role('Site Boss')
  await go('huddle')
  const ripple = await text('ripple')
  check('huddle shows the ripple behind the delay', ripple.includes('Lay 8 in. pipe') && ripple.includes('Set box culvert'))
  check('site boss sees no dollar figures', !/\$\d/.test(await page.locator('main').innerText()))
  await tap('slip-tk-hw3f')
  await page.getByTestId('card-tk-hw3f').getByRole('button', { name: '8', exact: true }).click()
  await tap('apply-delay-tk-hw3f')
  check('a new delay recalculates at once', (await text('ripple')).includes('Pour headwall 3'))
  await tap('unit-eq-pv').catch(() => undefined)
  await role('Day Worker')
  check('the worker’s own day moves', (await page.getByTestId('task-tk-lay5').innerText()).includes('3:00 PM'), await page.getByTestId('task-tk-lay5').innerText())
  await tap('lang-es')
  check('Spanish worker view', (await page.locator('main').innerText()).includes('Tu trabajo') && (await page.getByTestId('task-tk-lay5').innerText()).includes('Tender tubería'))
  check('worker sees no money', !/\$\d/.test(await page.locator('main').innerText()))
  await go('portfolio')
  check('worker cannot open the portfolio by link', (await page.evaluate(() => location.hash)) === '#/my-day')
  await tap('lang-en')

  // Machine fit
  await role('Project Manager')
  await go('takt')
  const before = await text('takt-stats')
  check('caliche needs about nine hours', /9\.0 hrs/.test(before), before.replace(/\n/g, ' '))
  await page.getByTestId('takt-soil').selectOption('sand')
  const sand = await text('takt-stats')
  check('changing the ground recalculates', sand !== before && !/9\.0 hrs/.test(sand))
  await page.getByTestId('takt-soil').selectOption('caliche')
  await beat(1200)
  await tap('bank-takt')
  data = await stored('sonoran')
  check('booking changes the board', data.tasks.find((row) => row.id === 'tk-lat5').hours < 4 && data.savings.some((row) => row.key === 'takt:tk-lat5'))
  await go('portfolio')
  check('booked savings reach the portfolio', (await text('portfolio-stats')) !== bookedBefore)
  await tap('draft-co')
  data = await stored('sonoran')
  const change = data.changeOrders.find((row) => row.voiceId)
  check('one tap drafts a change order from voice evidence', change?.status === 'Draft' && change.notes.includes('duct bank'))

  // Cut stock
  await go('cut-stock')
  const sticks = await page.getByTestId('cut-map').locator('rect').count()
  await page.getByTestId('cut-paste').fill(`Riser, 7'6", 4\n6 @ 52 in, Cleanout`)
  await tap('cut-load')
  check('cut map redraws from a pasted list', (await page.getByTestId('cut-map').locator('rect').count()) > sticks)
  await tap('bank-cutstock')

  // Weather
  await go('weather')
  await page.waitForTimeout(1500)
  const source = await text('weather-source')
  check('weather names its source', /Live forecast from Open-Meteo|sample weather|Offline/.test(source))
  console.log(`      weather source: ${source.split('\n')[0]}`)
  check('seven days, six checks', (await page.getByTestId('weather-grid').locator('tbody tr').count()) === 6)

  // Crew load, telemetry
  await go('crew-load')
  const load = await text('crewload-stats')
  await page.getByLabel('Hours behind', { exact: true }).last().fill('60')
  check('crew load recalculates', (await text('crewload-stats')) !== load)
  await go('telemetry')
  check('telemetry is labeled simulated', (await page.locator('main').innerText()).includes('Simulated demo telemetry'))
  await tap(page.getByTestId('tickets').getByRole('button', { name: 'Dispute' }).first())

  // A tagged-out machine cannot be dispatched
  await go('dispatch')
  await page.locator('main select').nth(1).selectOption('eq-140')
  const cards = (await stored('sonoran')).dispatch.length
  await page.getByRole('button', { name: 'Add to Board' }).click()
  check('dispatch lockout', (await page.getByText('MG-140 is tagged out').count()) > 0 && (await stored('sonoran')).dispatch.length === cards)

  // Flags, evidence, privacy
  await role('Day Worker')
  await tap('worker-flag')
  await tap('flag-safety')
  await page.getByTestId('flag-text').fill('Trench wall is starting to collapse on the west end')
  check('off shift, no location is taken', (await text('geo-note')).includes('not clocked in'))
  const jpeg = await photo(page)
  await page.getByTestId('attach-file').first().setInputFiles({ name: 'west-wall.jpg', mimeType: 'image/jpeg', buffer: jpeg })
  await page.getByRole('button', { name: 'west-wall.jpg' }).waitFor()
  await tap('flag-send')
  data = await stored('sonoran')
  const stopWork = data.flags[0]
  check('the words set stop-work, an owner, and a one-hour clock', stopWork.severity === 'stop-work' && stopWork.ownerRole === 'Superintendent' && Date.parse(stopWork.dueAt) - Date.parse(stopWork.at) === 3_600_000)
  check('photo is hashed and linked, with no location', data.attachments[0]?.sha256?.length === 64 && data.attachments[0].links.flagId === stopWork.id && data.attachments[0].geo === null && stopWork.geo === null)
  const hash = await page.evaluate(async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes)))].map((b) => b.toString(16).padStart(2, '0')).join(''), [...jpeg])
  check('the stored hash is the hash of the original file', data.attachments[0].sha256 === hash)
  await go('my-day')
  await tap('clock-in-sample')
  check('clocked in: the location promise is on screen', (await text('location-status')).includes('active only while clocked in'))
  await tap('worker-flag')
  await tap('flag-defect')
  await page.getByTestId('flag-text').fill('Gasket is pinched on joint 3')
  await page.getByText('Location and time will be saved').waitFor()
  await tap('flag-send')
  check('on shift, a flag carries its location in its own fields', (await stored('sonoran')).flags[0].geo?.accuracyM > 0)
  await tap('clock-out')
  check('clock-out turns location off', (await text('location-status')).includes('Location is off'))

  // Client copy has no EXIF
  await go('quality')
  await tap(page.getByRole('button', { name: 'west-wall.jpg' }))
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download client copy' }).click()])
  const copy = readFileSync(await download.path())
  check('client copy drops EXIF and GPS', jpeg.includes('GPSLatitude') && !copy.includes('GPSLatitude') && !copy.includes('Exif'))
  await page.keyboard.press('Escape')
  await page.getByLabel('Close preview').click().catch(() => undefined)

  await role('Superintendent')
  await go('quality')
  await tap(page.getByTestId(`flag-${stopWork.number}`).getByRole('button', { name: 'Make it a task' }))
  check('a flag becomes a corrective task', (await stored('sonoran')).tasks.some((row) => row.title.startsWith('Fix: Trench wall')))

  // Admin: permissions, privacy policy, harness, economics
  await role('Admin')
  await tap('tab-rbac')
  await page.getByLabel('Day Worker: Two-week lookahead').check()
  await tap('tab-privacy')
  await tap('mode-fleet-only')
  await role('Day Worker')
  check('transparency switch opens the lookahead to workers', (await text('bigger-picture')).includes('Coming up for your crew'))
  check('machines-only policy reaches the worker', (await text('location-status')).includes('never recorded'))
  await role('Admin')
  await go('harness')
  await page.getByTestId('prompt-task').fill('Write the huddle brief. Lead with the trench.')
  await tap('save-harness')
  check('harness edits are versioned', (await text('harness-history')).includes('v1.1.0'))
  await go('economics')
  const margin = await text('economics-stats')
  await page.getByLabel('Monthly price', { exact: true }).last().fill('700')
  check('a losing price is called out', (await page.getByText(/You lose \$/).count()) === 1 && (await text('economics-stats')) !== margin)
  await page.getByLabel('Monthly price', { exact: true }).last().fill('3576')
  await page.getByLabel('Daily cap', { exact: true }).fill('5')
  await tap('burst')
  check('the spend cap trips and falls back to rules', (await text('cap-level')).includes('local rules'))

  // Tenants
  await go('platform')
  await tap('tab-clients')
  await tap('open-copperstate')
  await page.getByText('Copper State Utility').first().waitFor()
  check('switching clients keeps HeavyOps as the title', (await text('product-title-header')) === 'HeavyOps')
  await role('Site Boss')
  const copper = await page.locator('main').innerText()
  check('no data crosses between clients', copper.includes('Trench sewer main') && !copper.includes('Marisol') && !copper.includes('JOB-0312'))
  await beat(1000)
  await role('Admin')
  await tap('tab-new')
  await page.getByTestId('client-name').fill('Mesa Verde Underground')
  await tap('wizard-next')
  await tap('wizard-next')
  await tap('roster-sample')
  check('the roster is read live', (await text('roster-preview')).includes('4 people, 2 machines'))
  await tap('wizard-next')
  await tap('wizard-next')
  await tap('wizard-launch')
  await page.getByText('Mesa Verde Underground').first().waitFor()
  const index = await page.evaluate(() => JSON.parse(localStorage.getItem('heavyops:platform')))
  const fresh = await stored(index.activeTenantId)
  check('the new client starts clean', index.tenants.length === 3 && fresh.jobs.length === 0 && fresh.rateBook.employees.length === 4 && fresh.voiceLog.length === 0)
  await go('my-day')
  check('an empty client does not crash', (await page.locator('main').innerText()).length > 40)

  // Audit, snapshot, reload
  await go('platform')
  await page.getByLabel('Active company').selectOption('sonoran')
  await page.waitForTimeout(200)
  await tap('tab-audit')
  check('audit chain verifies', (await page.locator('main').innerText()).includes('chain intact'))
  await tap('tab-backup')
  await tap('take-snapshot')
  const kept = (await stored('sonoran')).voiceLog.length
  await tap(page.getByRole('button', { name: 'Roll back' }).first())
  check('rollback keeps voice evidence', (await stored('sonoran')).voiceLog.length === kept)
  await page.reload()
  await page.getByTestId('product-title-header').waitFor()
  check('work survives a reload', (await stored('sonoran')).savings.some((row) => row.key === 'takt:tk-lat5'))

  // Offline
  await page.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker?.ready.then(() => true))
  await page.waitForTimeout(600)
  await t.setOffline(true)
  await page.reload()
  await page.getByTestId('product-title-header').waitFor({ timeout: 8000 })
  await role('Site Boss')
  check('opens and works with no connection', (await text('sync-pill')).includes('Offline'), await text('sync-pill'))
  await go('weather')
  await t.setOffline(false)
  await page.waitForTimeout(1600)
  check('the queue clears when back online', (await text('sync-pill')).includes('Saved'), await text('sync-pill'))
})

await session('Mobile field', { width: 390, height: 844 }, async (t) => {
  const { page, tap, role, text, stored, noOverflow } = t
  check('HeavyOps is the mobile title', (await text('product-title-header')) === 'HeavyOps')
  await role('Day Worker')
  await tap('lang-es')
  await tap('tab-tomorrow')
  check('tomorrow’s sheet can be previewed', (await page.locator('main').innerText()).includes('Colocar cajones'))
  await tap('tab-today')
  for (const id of ['big-ptt', 'worker-flag', 'clock-in']) {
    const box = await page.getByTestId(id).boundingBox()
    check(`${id} is glove sized`, box.height >= 56 && box.width >= 100, JSON.stringify(box))
  }
  await tap('sign-jsa')
  await tap('big-ptt')
  await tap('demo-horas')
  await page.getByTestId('raw-transcript').waitFor()
  check('Spanish note is read as Spanish', (await stored('sonoran')).voiceLog.at(-1).detectedLang === 'es')
  await noOverflow('voice review')
  if (shots) await page.screenshot({ path: join(shots, 'mobile-voice-review.png') })
  await tap(page.getByRole('dialog').getByRole('button', { name: 'Listo', exact: true }))
  await tap('sign-time')
  check('time sign-off posts a real timecard', (await stored('sonoran')).timecards.some((row) => row.diary.startsWith('Worker sign-off: Mateo')))
  await tap(page.getByRole('button', { name: 'Flag a problem' }).last())
  await noOverflow('flag sheet')
  if (shots) await page.screenshot({ path: join(shots, 'mobile-flag.png') })
  await page.keyboard.press('Escape')
  await role('Site Boss')
  await tap('push-sheets')
  await tap('prepare-sheets')
  const notices = (await stored('sonoran')).notices
  check('sheets are written in each person’s language', notices.some((row) => row.lang === 'es' && /Enrocado|Colocar|Colado|Cimbra|Abrir|Tu/.test(row.body)) && notices.some((row) => row.lang === 'en'))
  await page.keyboard.press('Escape')
})

if (!video) {
  await session('Every screen on desktop', { width: 1440, height: 900 }, everyScreen)
  await session('Every screen on a phone', { width: 390, height: 844 }, everyScreen)

  console.log('\nForecast service blocked')
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.route(/open-meteo/, (route) => route.abort())
  const page = await context.newPage()
  const errors = []
  let calls = 0
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('request', (request) => { if (request.url().includes('open-meteo')) calls += 1 })
  await page.goto(`${url}#/weather`)
  await page.getByText('This is sample weather').waitFor()
  check('weather falls back to labeled sample data', (await page.getByTestId('weather-grid').locator('tbody tr').count()) === 6 && errors.length === 0)
  for (const route of ['risk', 'portfolio', 'weather', 'huddle']) { await page.evaluate((next) => { location.hash = `#/${next}` }, route); await page.waitForTimeout(120) }
  check('a failing service is not hammered', calls <= 2, `${calls} calls`)
  await context.close()

  console.log('\nUpgrade from the version live today')
  const old = await browser.newContext()
  const legacy = await old.newPage()
  await legacy.addInitScript(() => {
    if (!localStorage.getItem('heavyops:platform')) localStorage.setItem('heavyops-v2', JSON.stringify({ schemaVersion: 3, company: { name: 'Renamed Civil', city: 'Yuma, AZ' }, jobs: [], estimates: [], equipment: [], previewRole: 'Owner / Admin' }))
  })
  const oldErrors = []
  legacy.on('pageerror', (error) => oldErrors.push(error.message))
  await legacy.goto(url)
  await legacy.getByText('Renamed Civil').first().waitFor()
  check('a v1 workspace opens with its own data', oldErrors.length === 0 && (await legacy.evaluate(() => Boolean(localStorage.getItem('heavyops-v2')))))
  await old.close()
}

await browser.close()
server.close()
console.log(`\n${passed} passed, ${failures.length} failed`)
if (shots) writeFileSync(join(shots, 'result.txt'), `${passed} passed, ${failures.length} failed\n${failures.join('\n')}\n`)
if (failures.length) {
  console.log(failures.map((row) => `  - ${row}`).join('\n'))
  process.exit(1)
}
