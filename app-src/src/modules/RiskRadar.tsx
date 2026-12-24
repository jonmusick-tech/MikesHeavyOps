import { useState } from 'react'
import { Stat, StatBand } from '../components/bits'
import { Button, PageHeader, Panel, StatusPill } from '../components/ui'
import { useUi } from '../components/uiContext'
import { reporterOf } from '../lib/flags'
import { addWorkdays, money, shortDate, workdayToday } from '../lib/format'
import { RISK_CATEGORIES, riskLevel, type RiskCategory, type RiskFix } from '../lib/risk'
import { toast } from '../lib/toast'
import { applyField, currentValues } from '../lib/voice/apply'
import { canOpen } from './registry'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import { Radar } from './Portfolio'

export function RiskRadar() {
  const { state, dispatch, can } = useStore()
  const { go, openVoice } = useUi()
  const { risks, forecast } = useOps()
  const [category, setCategory] = useState<RiskCategory | ''>('')
  const rows = risks.filter((row) => !category || row.category === category)
  const total = risks.reduce((sum, row) => sum + row.expected, 0)
  const week = addWorkdays(workdayToday(), 6)

  const fix = (action: RiskFix) => {
    if (action.kind === 'route') {
      if (canOpen(action.route, state.enabledModules, can)) go(action.route)
      else toast('This role cannot open that screen.', 'warn')
    } else if (action.kind === 'confirm-gate') {
      if (dispatch({ type: 'patchGate', id: action.gateId, patch: { status: 'confirmed' } })) toast('Confirmed. The risk is off the list.')
    } else if (action.kind === 'renew-gate') {
      if (dispatch({ type: 'patchGate', id: action.gateId, patch: { status: 'confirmed', expires: addWorkdays(workdayToday(), 15) } })) toast(`Renewed through ${shortDate(addWorkdays(workdayToday(), 15))}. Attach the new ticket number.`)
    } else {
      const record = state.voiceLog.find((row) => row.id === action.voiceId)
      const field = record?.distilledFields.find((row) => row.id === action.fieldId)
      if (!record || !field) return
      const values = currentValues(record, field)
      const result = applyField(state, record, field, values)
      if (typeof result === 'string') {
        toast(result, 'warn')
        return
      }
      if (!result.actions.every((row) => dispatch(row))) return
      dispatch({ type: 'decideVoice', recordId: record.id, decision: { at: new Date().toISOString(), by: reporterOf(state).name, fieldId: field.id, status: 'accepted', values, ref: result.ref } })
      toast(`${result.ref} drafted, with the voice note attached.`)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Risk Radar" subtitle="The quiet things that turn a good job into a losing one" />
      <StatBand>
        <Stat label="Weighted exposure" value={money(total)} hint="odds times cost" tone="bad" />
        <Stat label="If everything hit" value={money(risks.reduce((sum, row) => sum + row.impact, 0))} />
        <Stat label="Due this week" value={String(risks.filter((row) => row.due <= week).length)} hint={`of ${risks.length} open`} tone="warn" />
        <Stat label="Weather source" value={forecast.source === 'live' ? 'Live' : forecast.source === 'cached' ? 'Saved copy' : 'Sample'} hint="7-day forecast" />
      </StatBand>
      <div className="grid gap-4 xl:grid-cols-[380px_minmax(0,1fr)]">
        <div>
          <Panel title="By category">
            <Radar values={RISK_CATEGORIES.map((row) => ({ label: row.label, value: risks.filter((item) => item.category === row.id).reduce((sum, item) => sum + item.expected, 0) }))} />
            <div className="mt-2 flex flex-wrap gap-1.5">
              <FilterChip active={!category} onClick={() => setCategory('')} label={`All ${risks.length}`} />
              {RISK_CATEGORIES.map((row) => {
                const count = risks.filter((item) => item.category === row.id).length
                return count ? <FilterChip key={row.id} active={category === row.id} onClick={() => setCategory(row.id)} label={`${row.label} ${count}`} /> : null
              })}
            </div>
          </Panel>
        </div>
        <ol className="space-y-2" data-testid="risk-list">
          {rows.map((row) => {
            const level = riskLevel(row)
            return (
              <li key={row.id} className={`rounded-md border border-l-[6px] border-line bg-white p-3 ${level === 'bad' ? 'border-l-bad' : level === 'warn' ? 'border-l-warn' : 'border-l-[#8aa0b5]'}`}>
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                  <div className="min-w-0 flex-1 basis-72">
                    <div className="text-[15px] font-bold leading-snug">{row.title}</div>
                    <p className="mt-0.5 text-[13px] text-muted">{row.detail}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                      <StatusPill label={RISK_CATEGORIES.find((item) => item.id === row.category)?.label ?? ''} tone="muted" />
                      {state.jobs.find((job) => job.id === row.jobId)?.number} · by {shortDate(row.due)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className={`tabular text-lg font-bold ${level === 'bad' ? 'text-bad' : level === 'warn' ? 'text-warn' : ''}`}>{money(row.expected)}</div>
                    <div className="tabular text-[12px] text-muted">
                      {Math.round(row.likelihood * 100)}% of {money(row.impact)}
                    </div>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {row.fixes.map((action) => (
                    <Button key={action.label} tone={action.kind === 'route' ? 'ghost' : 'amber'} className="min-h-10" onClick={() => fix(action)}>
                      {action.label}
                    </Button>
                  ))}
                  {row.fixes.map((action) =>
                    action.kind === 'draft-co' ? (
                      <Button key="listen" className="min-h-10" onClick={() => openVoice({ recordId: action.voiceId })}>
                        Read the note
                      </Button>
                    ) : null,
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      </div>
      <p className="text-[13px] text-muted">Odds and dollar impacts are starting assumptions built into the rules, not learned from your history. Tune them once you have closed jobs to compare.</p>
    </div>
  )
}

function FilterChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} className={`min-h-9 rounded border px-2 text-[12px] font-semibold ${active ? 'border-navy bg-navy text-white' : 'border-line bg-white'}`}>
      {label}
    </button>
  )
}
