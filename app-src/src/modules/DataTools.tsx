import { useRef, useState } from 'react'
import { exportBackup, exportModuleCsv } from '../lib/export'
import { normalizeState } from '../lib/migrate'
import { useStore } from '../store/context'
import { Button, Panel } from '../components/ui'

export function DataTools() {
  const { state, dispatch } = useStore()
  const fileRef = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState('')

  return (
    <div className="space-y-3">
      <div>
        <h1 className="font-[family-name:var(--font-display)] text-2xl font-bold text-[#0b1c2c]">Data Tools</h1>
        <p className="text-sm text-[#5c6b78]">
          Back up, restore, export, or start a blank company workspace. All data stays in this browser. The same tools also live in Admin
          & Accounts.
        </p>
      </div>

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
              if (confirm('Start a blank workspace? Sample jobs and estimates will be cleared. Rate book will be empty so you can enter your company.')) {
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
