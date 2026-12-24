import { Panel, ScrollTable, StatusPill } from '../components/ui'
import { pricing } from '../lib/economics'
import { adapters, apiMode } from '../services/adapters'
import type { AdapterInfo } from '../services/adapters'

const ROWS: { need: string; now: string; prod: string; state: 'works' | 'partial' | 'backend' }[] = [
  { need: 'Optimizer math, cascade, risk scoring', now: 'Runs in the browser, free, no limit', prod: 'Same code runs on the server for scheduled briefs', state: 'works' },
  { need: 'Weather', now: 'Live Open-Meteo, saved for offline', prod: 'Commercial weather plan, cached once per jobsite', state: 'works' },
  { need: 'Speech to text', now: 'Browser speech or typed notes. Not built for 90 dBA', prod: `${pricing.stt.model}: $${pricing.stt.perAudioHour.toFixed(2)} an audio hour, follows English to Spanish mid-sentence`, state: 'partial' },
  { need: 'Understanding a note', now: 'Local bilingual rules. Predictable, but limited phrasing', prod: `${pricing.llm.fast.model} for cleanup, ${pricing.llm.reasoning.model} for claims, rules always on as the safety net`, state: 'partial' },
  { need: 'Sign-in and client separation', now: 'Role switcher and a storage prefix. Not security', prod: 'Backend auth, server-side permissions, Postgres row-level security', state: 'backend' },
  { need: 'Two people editing at once', now: 'One browser at a time', prod: 'Per-record versions in Postgres', state: 'backend' },
  { need: 'Photos and video', now: 'On this device only', prod: 'S3 with signed links, hash ledger, virus scan', state: 'backend' },
  { need: 'Sending sheets to the crew', now: 'Opens your own messaging app', prod: `SMS at about $${(pricing.sms.perSegment + pricing.sms.carrierFee).toFixed(4)} a segment, or free web push`, state: 'partial' },
  { need: 'Machine GPS', now: 'Simulated', prod: 'Samsara, Geotab, or Motive through one adapter. Client pays their own telematics bill', state: 'backend' },
  { need: 'Accounting', now: 'CSV export', prod: 'QuickBooks, Foundation, or Viewpoint job queue', state: 'backend' },
  { need: 'Uptime', now: 'As good as GitHub Pages, works offline after the first visit', prod: 'Two or more API instances, managed Postgres with failover, rolling deploys', state: 'backend' },
]

const LABEL = { works: ['Works now', 'good'], partial: ['Partly', 'warn'], backend: ['Needs backend', 'muted'] } as const

const PLAYBOOK = [
  ['Before the call', 'Get their roster and equipment list as a spreadsheet, and one current job.'],
  ['First hour', 'Spin up the instance, paste the lists, and set real wage and machine rates.'],
  ['First day', 'Load one live job. Put two crews on the huddle. Ignore every other screen.'],
  ['First week', 'Run the huddle daily. Book the first real savings. Tune the harness thresholds.'],
  ['After that', 'Turn on optimizers one at a time, and only when the site boss asks for the next one.'],
]

export function Blueprint() {
  const live: AdapterInfo[] = Object.values(adapters)
  return (
    <div className="space-y-4">
      <Panel title="What works today and what needs a server">
        <ScrollTable>
          <table className="data min-w-[860px]" data-testid="blueprint">
            <thead>
              <tr>
                <th>Need</th>
                <th>In this demo</th>
                <th>For paying clients</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {ROWS.map((row) => (
                <tr key={row.need}>
                  <td className="font-semibold">{row.need}</td>
                  <td>{row.now}</td>
                  <td>{row.prod}</td>
                  <td>
                    <StatusPill label={LABEL[row.state][0]} tone={LABEL[row.state][1]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
        <p className="mt-2 text-[13px] text-muted">
          Prices were read from vendor pages on {pricing.verifiedOn}. No uptime promise is honest until the backend has been load tested and has run in production, so treat 99.9% as a target to earn, not a feature.
        </p>
      </Panel>
      <Panel title={`Services in use: ${apiMode ? 'HeavyOps API' : 'standalone demo'}`}>
        <ul className="divide-y divide-line text-sm">
          {live.map((row) => (
            <li key={row.id} className="grid gap-1 py-2 md:grid-cols-[230px_120px_1fr]">
              <b>{row.label}</b>
              <span>
                <StatusPill label={row.mode === 'live-client' ? 'Real' : row.mode === 'local-demo' ? 'Local' : 'API'} tone={row.mode === 'live-client' ? 'good' : row.mode === 'local-demo' ? 'warn' : 'navy'} />
              </span>
              <span className="text-muted">{row.note}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[13px] text-muted">Building with VITE_API_BASE_URL set switches these to the backend in the repository’s backend folder. No screen changes.</p>
      </Panel>
      <Panel title="Getting a client live fast">
        <ol className="space-y-2">
          {PLAYBOOK.map(([when, what]) => (
            <li key={when} className="grid gap-1 text-sm md:grid-cols-[160px_1fr]">
              <b className="text-navy">{when}</b>
              <span>{what}</span>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  )
}
