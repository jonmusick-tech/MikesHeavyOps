import { useRef, useState } from 'react'
import { ROLE_PERMISSIONS, initialsFromName } from '../data/defaults'
import { exportBackup, exportModuleCsv } from '../lib/export'
import { uid } from '../lib/format'
import { normalizeState } from '../lib/migrate'
import { MODULE_REGISTRY, MODULE_SECTIONS } from './registry'
import { providerStatus } from '../services/aiProvider'
import { useStore } from '../store/context'
import { Button, Field, PageHeader, Panel, ScrollTable, Select, StatusPill, TextInput } from '../components/ui'
import { USER_ROLES, type AiProviderKind, type UserAccount, type UserRole } from '../types'

type Tab = 'users' | 'company' | 'modules' | 'ai' | 'auth' | 'data'

export function Admin() {
  const { state } = useStore()
  const [tab, setTab] = useState<Tab>('users')
  const companyName = state.company.name || 'Company'

  return (
    <div className="space-y-3">
      <PageHeader
        title="Admin & Accounts"
        subtitle={`Active company: ${companyName}. Beta workspace controls — there is no login wall.`}
      />
      <div className="inline-flex max-w-full items-center gap-2 rounded border border-[#d7d0c3] bg-[#fffdf8] px-2.5 py-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#5c6b78]">Active company</span>
        <span className="truncate text-sm font-semibold text-[#0b1c2c]">{companyName}</span>
      </div>
      <div className="no-print flex flex-wrap gap-2">
        {(
          [
            ['users', 'Users & Roles'],
            ['company', 'Company Profile'],
            ['modules', 'Module Catalog'],
            ['ai', 'AI Provider'],
            ['auth', 'Auth & Cloud Sync'],
            ['data', 'Data & Backup'],
          ] as const
        ).map(([id, label]) => (
          <Button key={id} tone={tab === id ? 'navy' : 'ghost'} onClick={() => setTab(id)}>
            {label}
          </Button>
        ))}
      </div>
      {tab === 'users' ? <UsersTab /> : null}
      {tab === 'company' ? <CompanyTab /> : null}
      {tab === 'modules' ? <ModulesTab /> : null}
      {tab === 'ai' ? <AiTab /> : null}
      {tab === 'auth' ? <AuthTab /> : null}
      {tab === 'data' ? <DataTab /> : null}
    </div>
  )
}

function UsersTab() {
  const { state, dispatch } = useStore()
  const [editing, setEditing] = useState<UserAccount | null>(null)

  const startNew = () => {
    setEditing({
      id: uid('usr'),
      name: '',
      email: '',
      role: 'Superintendent',
      active: true,
      title: '',
    })
  }

  return (
    <div className="space-y-3">
      <Panel title="Team members" actions={<Button tone="amber" onClick={startNew}>Add user</Button>}>
        {editing ? (
          <div className="mb-3 grid gap-2 rounded border border-[#d7d0c3] p-3 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="Name">
              <TextInput value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label="Email">
              <TextInput value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
            </Field>
            <Field label="Title">
              <TextInput value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </Field>
            <Field label="Role">
              <Select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as UserRole })}>
                {USER_ROLES.map((role) => (
                  <option key={role}>{role}</option>
                ))}
              </Select>
            </Field>
            <Field label="Status">
              <Select value={editing.active ? 'yes' : 'no'} onChange={(e) => setEditing({ ...editing, active: e.target.value === 'yes' })}>
                <option value="yes">Active</option>
                <option value="no">Inactive</option>
              </Select>
            </Field>
            <div className="flex items-end gap-2">
              <Button
                tone="amber"
                onClick={() => {
                  if (!editing.name.trim()) return
                  dispatch({ type: 'saveUser', row: editing })
                  setEditing(null)
                }}
              >
                Save user
              </Button>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
            </div>
          </div>
        ) : null}
        <ScrollTable>
          <table className="data min-w-[720px]">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {state.users.map((user) => (
                <tr key={user.id}>
                  <td>
                    <div className="font-semibold">{user.name}</div>
                    <div className="text-[11px] text-[#5c6b78]">{user.title}</div>
                  </td>
                  <td>{user.email || '—'}</td>
                  <td>{user.role}</td>
                  <td>
                    <StatusPill label={user.active ? 'Active' : 'Inactive'} tone={user.active ? 'good' : 'muted'} />
                  </td>
                  <td className="space-x-2 whitespace-nowrap">
                    <button type="button" className="underline" onClick={() => setEditing(user)}>
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'saveUser', row: { ...user, active: !user.active } })}
                    >
                      {user.active ? 'Deactivate' : 'Reactivate'}
                    </button>
                    <button type="button" className="text-[#b42318]" onClick={() => dispatch({ type: 'deleteUser', id: user.id })}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </Panel>

      <Panel title="Role permission matrix">
        <ScrollTable>
          <table className="data min-w-[640px]">
            <thead>
              <tr>
                <th>Role</th>
                <th>Access preview</th>
              </tr>
            </thead>
            <tbody>
              {USER_ROLES.map((role) => (
                <tr key={role}>
                  <td className="font-semibold">{role}</td>
                  <td>{ROLE_PERMISSIONS[role].join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
        <p className="mt-2 text-[12px] text-[#5c6b78]">
          Role preview in the header is visual only for beta. Every screen stays available so the tester can walk the full suite.
        </p>
      </Panel>
    </div>
  )
}

function CompanyTab() {
  const { state, dispatch } = useStore()
  const company = state.company
  return (
    <Panel title="Company profile">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Company name">
          <TextInput
            value={company.name}
            onChange={(e) => {
              const name = e.target.value
              dispatch({
                type: 'updateCompany',
                patch: { name, initials: company.initials || initialsFromName(name) },
              })
            }}
          />
        </Field>
        <Field label="City">
          <TextInput value={company.city} onChange={(e) => dispatch({ type: 'updateCompany', patch: { city: e.target.value } })} />
        </Field>
        <Field label="Location">
          <TextInput
            value={company.location}
            onChange={(e) => dispatch({ type: 'updateCompany', patch: { location: e.target.value } })}
          />
        </Field>
        <Field label="Initials">
          <TextInput
            value={company.initials}
            onChange={(e) => dispatch({ type: 'updateCompany', patch: { initials: e.target.value.slice(0, 3).toUpperCase() } })}
          />
        </Field>
        <Field label="Accent color">
          <div className="flex gap-2">
            <input
              type="color"
              value={company.accent || '#e0a01a'}
              onChange={(e) => dispatch({ type: 'updateCompany', patch: { accent: e.target.value } })}
              className="h-9 w-12 cursor-pointer rounded border border-[#d7d0c3] bg-white"
              aria-label="Accent color"
            />
            <TextInput value={company.accent} onChange={(e) => dispatch({ type: 'updateCompany', patch: { accent: e.target.value } })} />
          </div>
        </Field>
        <Field label="Default overhead %">
          <TextInput
            className="tabular"
            value={company.defaultOverheadPct}
            onChange={(e) => dispatch({ type: 'updateCompany', patch: { defaultOverheadPct: Number(e.target.value) || 0 } })}
          />
        </Field>
        <Field label="Default bond %">
          <TextInput
            className="tabular"
            value={company.defaultBondPct}
            onChange={(e) => dispatch({ type: 'updateCompany', patch: { defaultBondPct: Number(e.target.value) || 0 } })}
          />
        </Field>
        <Field label="Default tax %">
          <TextInput
            className="tabular"
            value={company.defaultTaxPct}
            onChange={(e) => dispatch({ type: 'updateCompany', patch: { defaultTaxPct: Number(e.target.value) || 0 } })}
          />
        </Field>
        <Field label="Default profit %">
          <TextInput
            className="tabular"
            value={company.defaultProfitPct}
            onChange={(e) => dispatch({ type: 'updateCompany', patch: { defaultProfitPct: Number(e.target.value) || 0 } })}
          />
        </Field>
      </div>
      <p className="mt-3 text-[12px] text-[#5c6b78]">
        Company name updates the active company badge in the top bar and prints on bid sheets and job cost reports. HeavyOps stays the product title. New estimates pick up the default markup rates.
      </p>
    </Panel>
  )
}

function ModulesTab() {
  const { state, dispatch } = useStore()
  return (
    <div className="space-y-3">
      {MODULE_SECTIONS.map((section) => (
        <Panel key={section.id} title={section.label}>
          <div className="space-y-2">
            {MODULE_REGISTRY.filter((mod) => mod.section === section.id).map((mod) => {
              const enabled = mod.status === 'planned' ? false : (state.enabledModules[mod.id] ?? mod.defaultEnabled)
              return (
                <div key={mod.id} className="flex flex-wrap items-start justify-between gap-3 rounded border border-[#d7d0c3] bg-white px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="font-semibold text-[#0b1c2c]">{mod.label}</div>
                      <StatusPill label={mod.status === 'planned' ? 'Planned' : 'Active'} tone={mod.status === 'planned' ? 'muted' : 'good'} />
                    </div>
                    <p className="mt-1 text-sm text-[#5c6b78]">{mod.description}</p>
                  </div>
                  {mod.status === 'planned' ? (
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#5c6b78]">Roadmap</span>
                  ) : mod.toggleable ? (
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={(e) => dispatch({ type: 'setModuleEnabled', moduleId: mod.id, enabled: e.target.checked })}
                      />
                      {enabled ? 'On' : 'Off'}
                    </label>
                  ) : (
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#1f7a4d]">Always on</span>
                  )}
                </div>
              )
            })}
          </div>
        </Panel>
      ))}
    </div>
  )
}

function AiTab() {
  const { state, dispatch } = useStore()
  return (
    <Panel title="AI Provider / Future Integration">
      <div className="mb-3">
        <StatusPill label={providerStatus(state.ai)} tone="good" />
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Provider">
          <Select
            value={state.ai.provider}
            onChange={(e) => dispatch({ type: 'updateAi', patch: { provider: e.target.value as AiProviderKind } })}
          >
            <option value="local-rules">Local Rules Engine</option>
            <option value="cloud-llm">Cloud LLM (coming later)</option>
            <option value="byo-api">BYO API (coming later)</option>
          </Select>
        </Field>
        <Field label="Model">
          <TextInput
            value={state.ai.model}
            onChange={(e) => dispatch({ type: 'updateAi', patch: { model: e.target.value } })}
            placeholder="Optional — used when a cloud provider is wired"
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Endpoint">
            <TextInput
              value={state.ai.endpoint}
              onChange={(e) => dispatch({ type: 'updateAi', patch: { endpoint: e.target.value } })}
              placeholder="https://your-llm-gateway.example/v1"
            />
          </Field>
        </div>
      </div>
      <p className="mt-3 text-sm text-[#5c6b78]">
        Beta always runs the local rules engine against live workspace data. Cloud LLM and BYO API settings are stored so a later drop-in
        provider can use the same Copilot screens. No API key is required today.
      </p>
    </Panel>
  )
}

function AuthTab() {
  return (
    <Panel title="Auth & Cloud Sync Readiness">
      <div className="mb-3">
        <StatusPill label="Local Browser Mode — Beta" tone="warn" />
      </div>
      <ul className="space-y-2 text-sm text-[#1c2834]">
        <li>Workspace data lives in this browser (`localStorage`). Reloading keeps the same company, bids, and jobs.</li>
        <li>No sign-in wall. The beta tester lands directly in the live suite.</li>
        <li>Architecture slots reserved: multi-tenant auth, per-user roles, and cloud sync of the same `AppState` document.</li>
        <li>Role Preview in the header shows how Owner, Estimator, Superintendent, Fleet, and Safety views will differ after accounts ship.</li>
      </ul>
    </Panel>
  )
}

function DataTab() {
  const { state, dispatch } = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')

  return (
    <div className="space-y-3">
      <Panel title="Backup / Restore">
        <div className="flex flex-wrap gap-2">
          <Button tone="amber" onClick={() => exportBackup(state)}>
            Export Full Backup (.json)
          </Button>
          <Button onClick={() => fileRef.current?.click()}>Import Backup (.json)</Button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (event) => {
              const file = event.target.files?.[0]
              if (!file) return
              try {
                const parsed = JSON.parse(await file.text())
                dispatch({ type: 'hydrate', state: normalizeState(parsed) })
                setMessage('Backup imported.')
              } catch {
                setMessage('Import failed. Choose a valid HeavyOps JSON backup.')
              }
              event.target.value = ''
            }}
          />
        </div>
      </Panel>
      <Panel title="Module CSV Exports">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => exportModuleCsv(state, 'estimates')}>Estimates CSV</Button>
          <Button onClick={() => exportModuleCsv(state, 'jobs')}>Jobs CSV</Button>
          <Button onClick={() => exportModuleCsv(state, 'timecards')}>Time Cards CSV</Button>
          <Button onClick={() => exportModuleCsv(state, 'dispatch')}>Dispatch CSV</Button>
          <Button onClick={() => exportModuleCsv(state, 'fleet')}>Fleet CSV</Button>
          <Button onClick={() => exportModuleCsv(state, 'safety')}>Safety CSV</Button>
          <Button onClick={() => exportModuleCsv(state, 'tm')}>T&M CSV</Button>
        </div>
      </Panel>
      <Panel title="Workspace">
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              if (confirm('Start a blank workspace? Sample jobs and estimates will be cleared.')) {
                dispatch({ type: 'blank' })
                setMessage('Blank workspace ready.')
              }
            }}
          >
            Start Blank Workspace
          </Button>
          <Button
            tone="amber"
            onClick={() => {
              if (confirm('Reset demo data to the original Arizona projects?')) {
                dispatch({ type: 'reset' })
                setMessage('Demo data restored.')
              }
            }}
          >
            Reset Demo Data
          </Button>
        </div>
        {message ? <p className="mt-2 text-sm text-[#1f7a4d]">{message}</p> : null}
      </Panel>
    </div>
  )
}
