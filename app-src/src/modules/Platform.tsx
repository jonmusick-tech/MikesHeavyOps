import { ArrowRightLeft, Check, Download, Plus, RotateCcw, ShieldCheck, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { BriefingCard } from '../components/BriefingCard'
import { Notice, NumberInput, Stat, StatBand } from '../components/bits'
import { MicButton } from '../components/MicButton'
import { RbacMatrix } from '../components/RbacMatrix'
import { Button, Field, PageHeader, Panel, ScrollTable, Select, StatusPill, TextInput } from '../components/ui'
import { CITIES } from '../data/cities'
import { verifyAudit } from '../lib/audit'
import { exportBackup } from '../lib/export'
import { downloadCsv, money, shortDate, stamp } from '../lib/format'
import { LOCATION_MODES } from '../lib/location'
import { normalizeState } from '../lib/migrate'
import { buildClient, parseRoster, RATE_PRESETS } from '../lib/onboard'
import { dropSnapshot, listSnapshots, loadTenant, MAX_SNAPSHOTS, takeSnapshot, tenantBytes, type TenantMeta } from '../lib/platform'
import { toast } from '../lib/toast'
import { usePlatform, useStore } from '../store/context'
import { Blueprint } from './Blueprint'
import { MODULE_REGISTRY } from './registry'

type Tab = 'clients' | 'new' | 'rbac' | 'privacy' | 'audit' | 'backup' | 'blueprint'

const TABS: { id: Tab; label: string }[] = [
  { id: 'clients', label: 'Clients' },
  { id: 'new', label: 'New client' },
  { id: 'rbac', label: 'Permissions' },
  { id: 'privacy', label: 'Location & privacy' },
  { id: 'audit', label: 'Audit log' },
  { id: 'backup', label: 'Backup & rollback' },
  { id: 'blueprint', label: 'Scaling plan' },
]

export function Platform() {
  const [tab, setTab] = useState<Tab>('clients')
  return (
    <div className="space-y-4">
      <PageHeader title="Platform & Tenants" subtitle="Every client runs in its own instance" />
      <div className="scroll-x">
        <div className="flex min-w-max gap-1.5" role="tablist">
          {TABS.map((row) => (
            <button key={row.id} type="button" role="tab" aria-selected={tab === row.id} onClick={() => setTab(row.id)} className={`min-h-11 rounded-md border-2 px-3 text-sm font-bold ${tab === row.id ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy'}`} data-testid={`tab-${row.id}`}>
              {row.label}
            </button>
          ))}
        </div>
      </div>
      {tab === 'clients' ? <Clients onNew={() => setTab('new')} /> : null}
      {tab === 'new' ? <NewClientWizard /> : null}
      {tab === 'rbac' ? <RbacMatrix /> : null}
      {tab === 'privacy' ? <Privacy /> : null}
      {tab === 'audit' ? <AuditTab /> : null}
      {tab === 'backup' ? <BackupTab /> : null}
      {tab === 'blueprint' ? <Blueprint /> : null}
    </div>
  )
}

function Clients({ onNew }: { onNew: () => void }) {
  const { index, tenant, switchTenant, deleteTenant } = usePlatform()
  const { state } = useStore()
  // Other tenants are read from storage; the active one is live.
  const rows = useMemo(() => index.tenants.map((meta) => ({ meta, data: meta.id === tenant.id ? state : loadTenant(meta.id) })), [index.tenants, tenant.id, state])
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="tenants">
        {rows.map(({ meta, data }) => (
          <TenantCard key={meta.id} meta={meta} active={meta.id === tenant.id} jobs={data.jobs.length} people={data.rateBook.employees.length} units={data.equipment.length} contract={data.jobs.reduce((sum, row) => sum + row.contractValue, 0)} onOpen={() => switchTenant(meta.id)} onDelete={meta.kind === 'client' ? () => { if (confirm(`Delete ${meta.name} and everything in it? This cannot be undone.`)) deleteTenant(meta.id) } : undefined} />
        ))}
        <button type="button" onClick={onNew} className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-md border-2 border-dashed border-[#8aa0b5] bg-white text-navy hover:border-amber hover:bg-[#fff8e1]">
          <Plus size={28} />
          <span className="font-bold">Spin up a new client</span>
        </button>
      </div>
      <BriefingCard harnessId="admin" />
    </div>
  )
}

function TenantCard({ meta, active, jobs, people, units, contract, onOpen, onDelete }: { meta: TenantMeta; active: boolean; jobs: number; people: number; units: number; contract: number; onOpen: () => void; onDelete?: () => void }) {
  return (
    <article className={`rounded-md border-2 bg-white p-3 ${active ? 'border-navy' : 'border-line'}`}>
      <div className="flex items-start gap-3">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded font-bold text-[#1a1406]" style={{ background: meta.accent }}>
          {meta.initials}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-bold text-navy">{meta.name}</h2>
          <p className="text-[13px] text-muted">
            {meta.city || 'No city set'} · {meta.kind === 'demo' ? 'Sample client' : `Since ${shortDate(meta.createdAt.slice(0, 10))}`}
          </p>
        </div>
      </div>
      <p className="tabular mt-3 text-sm">
        {jobs} job{jobs === 1 ? '' : 's'}, {people} people, {units} machines
      </p>
      <p className="tabular text-sm text-muted">
        {money(contract)} under contract{tenantBytes(meta.id) ? ` · ${Math.round(tenantBytes(meta.id) / 1024)} KB stored` : ''}
      </p>
      <div className="mt-3 flex gap-2">
        {active ? (
          <span className="inline-flex min-h-10 items-center gap-1 text-sm font-bold text-good">
            <Check size={16} /> You are here
          </span>
        ) : (
          <Button tone="navy" className="min-h-10" onClick={onOpen} data-testid={`open-${meta.id}`}>
            <ArrowRightLeft size={14} /> Switch to this client
          </Button>
        )}
        {onDelete ? (
          <Button className="min-h-10 !text-bad" onClick={onDelete} aria-label={`Delete ${meta.name}`}>
            <Trash2 size={14} />
          </Button>
        ) : null}
      </div>
    </article>
  )
}

const ACCENTS = ['#e0a01a', '#35b5a6', '#7fb2e5', '#f08a5d', '#a3c14a', '#c9a3e6']
const SAMPLE = `person, Rosa Medina, Foreman, es
person, Cal Whitaker, Operator
person, Beto Luna, Laborer, es
person, Jess Tran, Laborer
unit, EX-01, CAT 320 Excavator, 2480, 128
unit, MX-02, CAT 305 Mini Excavator, 910, 68`

function NewClientWizard() {
  const { createTenant } = usePlatform()
  const [step, setStep] = useState(0)
  const [startedAt] = useState(() => Date.now())
  const [name, setName] = useState('')
  const [city, setCity] = useState(CITIES[0].name)
  const [accent, setAccent] = useState(ACCENTS[1])
  const [preset, setPreset] = useState('utility')
  const [text, setText] = useState('')
  const [modules, setModules] = useState<Record<string, boolean>>({})
  const roster = useMemo(() => parseRoster(text), [text])
  const place = CITIES.find((row) => row.name === city) ?? CITIES[0]
  const steps = ['Brand', 'Rates', 'Crew and iron', 'Modules', 'Launch']

  const launch = () => {
    const seconds = Math.max(1, Math.round((Date.now() - startedAt) / 1000))
    const meta = createTenant(buildClient({ name, city: place.name, lat: place.lat, lon: place.lon, accent, preset, roster, modules }))
    if (meta) toast(`${meta.name} is live. Set up in ${seconds >= 90 ? `${Math.round(seconds / 60)} minutes` : `${seconds} seconds`}.`)
    else toast('This browser is out of storage. Delete a client or old snapshots first.', 'bad')
  }

  return (
    <Panel title="Spin up a new client">
      <ol className="mb-4 grid grid-cols-5 gap-1.5">
        {steps.map((label, i) => (
          <li key={label}>
            <button type="button" disabled={i > step && !name.trim()} onClick={() => setStep(i)} className="w-full text-left text-[13px]" aria-current={i === step ? 'step' : undefined}>
              <span className={`mb-1 block h-2 rounded-sm ${i <= step ? 'bg-amber' : 'bg-well'}`} />
              <span className={i === step ? 'font-bold text-navy' : 'text-muted'}>{label}</span>
            </button>
          </li>
        ))}
      </ol>

      {step === 0 ? (
        <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Company name">
              <TextInput className="min-h-11" autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="Mesa Verde Underground" data-testid="client-name" />
            </Field>
          </div>
          <Field label="Region, sets the weather">
            <Select className="min-h-11" value={city} onChange={(event) => setCity(event.target.value)}>
              {CITIES.map((row) => (
                <option key={row.name}>{row.name}</option>
              ))}
            </Select>
          </Field>
          <div>
            <div className="mb-1 text-[12px] font-semibold text-muted">Brand color</div>
            <div className="flex gap-2">
              {ACCENTS.map((row) => (
                <button key={row} type="button" onClick={() => setAccent(row)} aria-pressed={accent === row} aria-label={`Color ${row}`} className={`h-11 w-11 rounded border-4 ${accent === row ? 'border-navy' : 'border-white'}`} style={{ background: row }} />
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {step === 1 ? (
        <div className="grid gap-3 md:grid-cols-3">
          {RATE_PRESETS.map((row) => (
            <button key={row.id} type="button" aria-pressed={preset === row.id} onClick={() => setPreset(row.id)} className={`rounded-md border-2 p-3 text-left ${preset === row.id ? 'border-navy bg-[#f4f7f9]' : 'border-line bg-white'}`}>
              <span className="block font-bold text-navy">{row.label}</span>
              <span className="mt-1 block text-[13px] text-muted">{row.detail}</span>
            </button>
          ))}
          <p className="text-[13px] text-muted md:col-span-3">Starter rates only. Replace them with the client’s own before anyone bids with them.</p>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="text-[13px] font-bold text-navy">Paste a list, or just say it</span>
              <MicButton label="roster" onText={(value) => setText((prev) => `${prev}\n${value}`.trim())} />
            </div>
            <textarea className="input min-h-48 font-mono text-[13px]" value={text} onChange={(event) => setText(event.target.value)} placeholder={'person, Name, Role, es\nunit, Code, Make model, Hours, Rate\n\nor: Add employee Rosa Medina as a foreman.'} aria-label="Crew and equipment list" data-testid="roster-text" />
            <Button className="mt-2" onClick={() => setText(SAMPLE)} data-testid="roster-sample">
              Fill with a sample
            </Button>
          </div>
          <div className="text-sm" data-testid="roster-preview">
            <h3 className="font-bold text-navy">
              {roster.employees.length} people, {roster.equipment.length} machines
            </h3>
            <ul className="mt-2 space-y-1">
              {roster.employees.map((row, i) => (
                <li key={`e${i}`}>
                  <b>{row.name}</b> {row.role}, {row.lang === 'es' ? 'Español' : 'English'}
                </li>
              ))}
              {roster.equipment.map((row, i) => (
                <li key={`u${i}`}>
                  <b>{row.code}</b> {row.name}, {row.klass.toLowerCase()}, {row.hourMeter.toLocaleString('en-US')} hrs, ${row.hourlyRate}/hr
                </li>
              ))}
            </ul>
            {roster.rejected.length ? <p className="mt-2 text-bad">Could not read: {roster.rejected.join('; ')}</p> : null}
          </div>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="grid gap-2 md:grid-cols-2">
          {MODULE_REGISTRY.filter((row) => row.status === 'active' && row.toggleable).map((row) => (
            <label key={row.id} className="flex min-h-14 items-start gap-3 rounded-md border border-line bg-white p-3">
              <input type="checkbox" className="mt-0.5 h-5 w-5 accent-amber" checked={modules[row.id] ?? row.defaultEnabled} onChange={(event) => setModules({ ...modules, [row.id]: event.target.checked })} />
              <span>
                <span className="block text-sm font-bold text-navy">{row.label}</span>
                <span className="block text-[13px] text-muted">{row.description}</span>
              </span>
            </label>
          ))}
        </div>
      ) : null}

      {step === 4 ? (
        <div className="flex flex-wrap items-center gap-4 rounded-md bg-navy p-4 text-white">
          <div className="grid h-14 w-14 place-items-center rounded text-lg font-bold text-[#1a1406]" style={{ background: accent }}>
            {name.trim().slice(0, 2).toUpperCase() || '?'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xl font-bold">{name || 'Name the company first'}</div>
            <div className="text-sm text-[#c6d3df]">
              {place.name}. {RATE_PRESETS.find((row) => row.id === preset)?.label} rates. {roster.employees.length} people, {roster.equipment.length} machines. No data from any other client.
            </div>
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex justify-between gap-2">
        <Button className="min-h-11" disabled={step === 0} onClick={() => setStep(step - 1)}>
          Back
        </Button>
        {step < 4 ? (
          <Button tone="navy" className="min-h-11" disabled={!name.trim()} onClick={() => setStep(step + 1)} data-testid="wizard-next">
            Next
          </Button>
        ) : (
          <Button tone="amber" className="min-h-11" disabled={!name.trim()} onClick={launch} data-testid="wizard-launch">
            Launch this instance
          </Button>
        )}
      </div>
    </Panel>
  )
}

function Privacy() {
  const { state, dispatch } = useStore()
  const policy = state.locationPolicy
  const open = state.shifts.filter((row) => !row.clockOut)
  const tagged = state.flags.filter((row) => row.geo).length + state.attachments.filter((row) => row.geo).length + state.voiceLog.filter((row) => row.geo).length
  return (
    <div className="space-y-4">
      <StatBand>
        <Stat label="People on the clock now" value={String(open.length)} hint="the only people with location on" />
        <Stat label="Readings per shift" value={policy.mode === 'geofence-ping' ? '2' : policy.mode === 'fleet-only' ? '0' : `1 every ${policy.breadcrumbMinutes} min`} />
        <Stat label="Captures with a location" value={String(tagged)} hint="stored beside the file, not in it" />
        <Stat label="Location kept for" value={`${policy.retentionDays} days`} />
      </StatBand>
      <Panel title="How people’s location is used">
        <div className="grid gap-3 md:grid-cols-3" data-testid="location-policy">
          {LOCATION_MODES.map((row) => (
            <button key={row.id} type="button" aria-pressed={policy.mode === row.id} onClick={() => dispatch({ type: 'setLocationPolicy', policy: { ...policy, mode: row.id } })} className={`rounded-md border-2 p-3 text-left ${policy.mode === row.id ? 'border-navy bg-[#f4f7f9]' : 'border-line bg-white'}`} data-testid={`mode-${row.id}`}>
              <span className="flex items-center gap-2 font-bold text-navy">
                {policy.mode === row.id ? <Check size={16} className="text-good" /> : null}
                {row.label}
              </span>
              <span className="mt-1 block text-[13px] text-muted">{row.detail}</span>
              {row.id === 'geofence-ping' ? <span className="mt-2 inline-block"><StatusPill label="Default" tone="good" /></span> : null}
            </button>
          ))}
        </div>
        <div className="mt-4 grid max-w-2xl grid-cols-2 gap-3 sm:grid-cols-3">
          <NumberInput label="Site boundary" unit="meters" value={policy.geofenceRadiusM} min={50} max={5000} step={50} onChange={(geofenceRadiusM) => dispatch({ type: 'setLocationPolicy', policy: { ...policy, geofenceRadiusM } })} />
          <NumberInput label="Breadcrumb every" unit="minutes" value={policy.breadcrumbMinutes} min={5} max={60} onChange={(breadcrumbMinutes) => dispatch({ type: 'setLocationPolicy', policy: { ...policy, breadcrumbMinutes } })} />
          <NumberInput label="Delete location after" unit="days" value={policy.retentionDays} min={7} max={730} onChange={(retentionDays) => dispatch({ type: 'setLocationPolicy', policy: { ...policy, retentionDays } })} />
        </div>
      </Panel>
      <Panel title="Rules that do not change">
        <ul className="list-disc space-y-1.5 pl-5 text-sm">
          <li>No clock-in, no location. A photo, voice note, or flag sent off shift saves its time and nothing else.</li>
          <li>Clock-out stops location at once.</li>
          <li>Workers see their own shift status and nobody else’s.</li>
          <li>Coordinates live in their own columns. Client copies of photos are re-encoded, which removes GPS and camera details.</li>
          <li>Deleting old coordinates on schedule runs on the backend. This demo stores the setting only.</li>
        </ul>
      </Panel>
    </div>
  )
}

function AuditTab() {
  const { state } = useStore()
  const [query, setQuery] = useState('')
  const broken = useMemo(() => verifyAudit(state.audit), [state.audit])
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase()
    return [...state.audit].reverse().filter((row) => !q || `${row.summary} ${row.actor} ${row.role} ${row.type}`.toLowerCase().includes(q))
  }, [state.audit, query])
  return (
    <Panel
      title="Audit log"
      actions={
        <Button onClick={() => downloadCsv('heavyops-audit.csv', [['Seq', 'Time (UTC)', 'Actor', 'Role', 'Type', 'Summary', 'Previous', 'Hash'], ...state.audit.map((row) => [row.seq, row.at, row.actor, row.role, row.type, row.summary, row.prev, row.hash])])}>
          <Download size={14} /> CSV
        </Button>
      }
    >
      <Notice tone={broken === null ? 'good' : 'bad'}>
        <span className="inline-flex items-center gap-2">
          <ShieldCheck size={16} />
          {broken === null ? `${state.audit.length} entries, chain intact. Each one is linked to the one before it.` : `The chain breaks at entry ${broken}. Someone edited storage directly.`}
        </span>
      </Notice>
      <TextInput className="my-3 min-h-10 !w-full sm:!w-80" placeholder="Filter" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Filter audit log" />
      <ScrollTable>
        <table className="data min-w-[760px]" data-testid="audit">
          <thead>
            <tr>
              <th>#</th>
              <th>When</th>
              <th>Who</th>
              <th>What</th>
              <th>Hash</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-6 text-center text-muted">
                  Nothing logged yet. Change something and it shows up here.
                </td>
              </tr>
            ) : null}
            {rows.slice(0, 120).map((row) => (
              <tr key={row.seq}>
                <td className="tabular">{row.seq}</td>
                <td className="tabular whitespace-nowrap">{stamp(row.at)}</td>
                <td>
                  {row.actor}
                  <div className="text-[12px] text-muted">{row.role}</div>
                </td>
                <td>{row.summary}</td>
                <td className="font-mono text-[11px] text-muted">{row.hash}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </Panel>
  )
}

function BackupTab() {
  const { state, dispatch } = useStore()
  const { tenant } = usePlatform()
  const [snapshots, setSnapshots] = useState(() => listSnapshots(tenant.id))
  const [label, setLabel] = useState('')
  const file = useRef<HTMLInputElement>(null)

  const snap = (name: string): boolean => {
    const next = takeSnapshot(tenant.id, name, state)
    if (!next) {
      toast('Not enough browser storage for a snapshot. Delete one first.', 'bad')
      return false
    }
    setSnapshots(next)
    return true
  }

  return (
    <div className="space-y-4">
      <Panel title={`Snapshots of ${tenant.name}`}>
        <div className="flex flex-wrap gap-2">
          <TextInput className="min-h-11 !w-full sm:!w-72" value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Before the rate change" aria-label="Snapshot name" />
          <Button tone="navy" className="min-h-11" onClick={() => { if (snap(label.trim() || 'Manual snapshot')) { setLabel(''); toast('Snapshot saved.') } }} data-testid="take-snapshot">
            Save a snapshot
          </Button>
        </div>
        <ul className="mt-3 divide-y divide-line" data-testid="snapshots">
          {snapshots.length === 0 ? <li className="py-2 text-sm text-muted">No snapshots yet. The last {MAX_SNAPSHOTS} are kept.</li> : null}
          {snapshots.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>
                <b>{row.label}</b> <span className="tabular text-muted">{stamp(row.at)}, {Math.round(row.bytes / 1024)} KB</span>
              </span>
              <span className="flex gap-2">
                <Button
                  className="min-h-10"
                  onClick={() => {
                    if (!confirm(`Roll back to "${row.label}"? A snapshot of right now is saved first.`) || !snap(`Before rollback to ${row.label}`)) return
                    if (dispatch({ type: 'hydrate', state: normalizeState(row.state), source: `snapshot "${row.label}"` })) toast('Rolled back. Voice evidence and the audit log were kept.')
                  }}
                >
                  <RotateCcw size={14} /> Roll back
                </Button>
                <Button className="min-h-10" onClick={() => setSnapshots(dropSnapshot(tenant.id, row.id))} aria-label={`Delete ${row.label}`}>
                  <Trash2 size={14} />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </Panel>
      <Panel title="Files">
        <div className="flex flex-wrap gap-2">
          <Button tone="amber" className="min-h-11" onClick={() => exportBackup(state)}>
            <Download size={15} /> Export this client (.json)
          </Button>
          <Button className="min-h-11" onClick={() => file.current?.click()}>
            <Upload size={15} /> Import a backup
          </Button>
          <input
            ref={file}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (event) => {
              const picked = event.target.files?.[0]
              event.target.value = ''
              if (!picked) return
              try {
                const parsed: unknown = JSON.parse(await picked.text())
                if (!parsed || typeof parsed !== 'object' || !('company' in parsed) || !('jobs' in parsed)) throw new Error('shape')
                if (!snap('Before import')) return
                if (dispatch({ type: 'hydrate', state: normalizeState(parsed), source: picked.name })) toast('Backup imported.')
              } catch {
                toast('That file is not a HeavyOps backup.', 'bad')
              }
            }}
          />
          <Button
            className="min-h-11"
            onClick={() => {
              if (confirm(tenant.kind === 'demo' ? 'Put the sample data back the way it started?' : 'Clear this workspace?') && snap('Before reset')) dispatch({ type: tenant.kind === 'demo' ? 'reset' : 'blank' })
            }}
          >
            <RotateCcw size={15} /> {tenant.kind === 'demo' ? 'Reset sample data' : 'Clear workspace'}
          </Button>
        </div>
        <p className="mt-2 text-[13px] text-muted">Photos and videos stay on this device and are not inside the JSON file. Their hashes and times are.</p>
      </Panel>
    </div>
  )
}
