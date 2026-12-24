import { Download, History, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { BriefingBody } from '../components/BriefingCard'
import { Notice, NumberInput } from '../components/bits'
import { Button, Field, PageHeader, Panel, Select, StatusPill, TextInput } from '../components/ui'
import { reporterOf } from '../lib/flags'
import { downloadJson, stamp } from '../lib/format'
import { buildBriefing, bumpVersion, checkHarness, defaultHarness, HARNESS_IDS } from '../lib/harness'
import { toast } from '../lib/toast'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { HarnessConfig, HarnessId, ModelTier } from '../typesOps'

const words = (key: string) => key.replace(/([A-Z])/g, ' $1').replace(/^./, (ch) => ch.toUpperCase()).replace(/\bUsd\b/, '($)').replace(/\b[Pp]ct\b/, '(%)')

export function HarnessStudio() {
  const { state, dispatch } = useStore()
  const { cascade, forecast, risks } = useOps()
  const [id, setId] = useState<HarnessId>('site-boss')
  const [draft, setDraft] = useState<HarnessConfig>(state.harness['site-boss'])
  const [note, setNote] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const saved = state.harness[id]
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved)
  const issues = checkHarness(draft)
  const preview = useMemo(() => buildBriefing({ ...state, harness: { ...state.harness, [id]: draft } }, id, { cascade, forecast, risks }, 'preview'), [state, id, draft, cascade, forecast, risks])
  const history = state.harnessHistory.filter((row) => row.config.id === id).reverse()

  const pick = (next: HarnessId) => {
    if (dirty && !confirm('Leave without saving your changes?')) return
    setId(next)
    setDraft(state.harness[next])
    setNote('')
  }

  const save = () => {
    if (issues.length) return
    const config = { ...draft, version: bumpVersion(saved.version) }
    if (dispatch({ type: 'saveHarness', config, note: note.trim() || 'No note', by: reporterOf(state).name, at: new Date().toISOString() })) {
      setDraft(config)
      setNote('')
      toast(`${config.title} saved as v${config.version}.`)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader title="AI Harness Config" subtitle="Tune what each role is told, when, and which model writes it. No code" />
      <div className="flex flex-wrap gap-2" role="tablist">
        {HARNESS_IDS.map((item) => (
          <button key={item} type="button" role="tab" aria-selected={id === item} onClick={() => pick(item)} className={`min-h-11 rounded-md border-2 px-3 text-sm font-bold ${id === item ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy'}`} data-testid={`harness-${item}`}>
            {state.harness[item].role} <span className="tabular font-normal opacity-75">v{state.harness[item].version}</span>
          </button>
        ))}
      </div>
      <p className="max-w-3xl text-sm">
        <StatusPill label={draft.direction === 'distill' ? 'Boils down for the field' : 'Builds up from the field'} tone="navy" /> {draft.purpose}
      </p>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="min-w-0 space-y-4">
          <Panel title="What it covers">
            <ul className="space-y-2">
              {draft.sections.map((row, i) => (
                <li key={row.id} className="grid grid-cols-[24px_minmax(0,1fr)_92px] items-center gap-2">
                  <input type="checkbox" className="h-5 w-5 accent-amber" checked={row.enabled} onChange={(event) => setDraft({ ...draft, sections: draft.sections.map((item, n) => (n === i ? { ...item, enabled: event.target.checked } : item)) })} aria-label={`Include ${row.label}`} />
                  <TextInput value={row.label} onChange={(event) => setDraft({ ...draft, sections: draft.sections.map((item, n) => (n === i ? { ...item, label: event.target.value } : item)) })} aria-label="Section name" />
                  <label className="flex items-center gap-1 text-[12px] text-muted">
                    Max
                    <TextInput type="number" min={1} max={12} className="tabular" value={row.limit} onChange={(event) => setDraft({ ...draft, sections: draft.sections.map((item, n) => (n === i ? { ...item, limit: Math.min(12, Math.max(1, Number(event.target.value) || 1)) } : item)) })} aria-label={`Most lines for ${row.label}`} />
                  </label>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel title="When something is worth saying">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Object.entries(draft.thresholds).map(([key, value]) => (
                <NumberInput key={key} label={words(key)} value={value} step={value < 2 ? 0.05 : 1} onChange={(next) => setDraft({ ...draft, thresholds: { ...draft.thresholds, [key]: next } })} />
              ))}
            </div>
          </Panel>
          <Panel title="When it goes out">
            <ul className="space-y-2 text-sm">
              {draft.cadences.map((row, i) => (
                <li key={row.id} className="flex flex-wrap items-center gap-2">
                  <input type="checkbox" className="h-5 w-5 accent-amber" checked={row.enabled} onChange={(event) => setDraft({ ...draft, cadences: draft.cadences.map((item, n) => (n === i ? { ...item, enabled: event.target.checked } : item)) })} aria-label={row.label} />
                  <span className="flex-1">{row.label}</span>
                  <TextInput className="!w-32 font-mono text-[12px]" value={row.cron} onChange={(event) => setDraft({ ...draft, cadences: draft.cadences.map((item, n) => (n === i ? { ...item, cron: event.target.value } : item)) })} aria-label={`Schedule for ${row.label}`} />
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-muted">Schedules run on the backend, in the client’s time zone.</p>
          </Panel>
          <Panel title="Who writes it">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Object.entries(draft.routing).map(([key, tier]) => (
                <Field key={key} label={words(key)}>
                  <Select value={tier} onChange={(event) => setDraft({ ...draft, routing: { ...draft.routing, [key]: event.target.value as ModelTier } })}>
                    <option value="rules">Rules, free</option>
                    <option value="fast">Fast model</option>
                    <option value="reasoning">Reasoning model</option>
                  </Select>
                </Field>
              ))}
              <NumberInput label="Longest answer" unit="tokens" value={draft.maxOutputTokens} step={50} onChange={(maxOutputTokens) => setDraft({ ...draft, maxOutputTokens })} />
            </div>
          </Panel>
          <Panel title="Prompts">
            <Field label="What to write">
              <textarea className="input min-h-28 text-[13px]" value={draft.prompt.task} onChange={(event) => setDraft({ ...draft, prompt: { ...draft.prompt, task: event.target.value } })} data-testid="prompt-task" />
            </Field>
            <details className="mt-3">
              <summary className="cursor-pointer text-[13px] font-bold text-navy">Safety rules, shared by every role</summary>
              <textarea className="input mt-2 min-h-40 text-[13px]" value={draft.prompt.system} onChange={(event) => setDraft({ ...draft, prompt: { ...draft.prompt, system: event.target.value } })} aria-label="System prompt" />
            </details>
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="space-y-3 xl:sticky xl:top-24">
            <Panel title="Live preview">
              <BriefingBody briefing={preview} />
              <p className="mt-3 text-[13px] text-muted">Written by local rules from today’s board. Prompts and model choices take effect once the backend is connected.</p>
            </Panel>
            {issues.map((row) => (
              <Notice key={row} tone="bad">
                {row}
              </Notice>
            ))}
            <div className="panel flex flex-wrap items-end gap-2 p-3">
              <div className="min-w-48 flex-1">
                <Field label="What changed and why">
                  <TextInput className="min-h-11" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Foremen wanted earlier drift warnings" />
                </Field>
              </div>
              <Button tone="amber" className="min-h-11" disabled={!dirty || issues.length > 0} onClick={save} data-testid="save-harness">
                Save as v{bumpVersion(saved.version)}
              </Button>
              <Button className="min-h-11" disabled={!dirty} onClick={() => setDraft(saved)}>
                Undo
              </Button>
            </div>
            <Panel title="Versions">
              <div className="mb-2 flex flex-wrap gap-2">
                <Button onClick={() => downloadJson(`${id}.json`, saved)}>
                  <Download size={14} /> Export config
                </Button>
                <Button onClick={() => file.current?.click()}>
                  <Upload size={14} /> Import config
                </Button>
                <Button onClick={() => setDraft({ ...defaultHarness()[id], version: saved.version })}>Load the shipped default</Button>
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
                      const parsed = JSON.parse(await picked.text()) as HarnessConfig
                      if (parsed.id !== id || !Array.isArray(parsed.sections) || !Array.isArray(parsed.cadences) || !parsed.prompt?.system || !parsed.thresholds || !parsed.routing) throw new Error('shape')
                      setDraft({ ...saved, ...parsed, version: saved.version })
                      toast('Loaded as a draft. Check the preview, then save.')
                    } catch {
                      toast(`That is not a ${saved.role} harness file.`, 'bad')
                    }
                  }}
                />
              </div>
              {history.length === 0 ? <p className="text-sm text-muted">Running the version that shipped with HeavyOps.</p> : null}
              <ul className="divide-y divide-line text-sm" data-testid="harness-history">
                {history.map((row) => (
                  <li key={row.config.version} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      <b>v{row.config.version}</b> {row.note}
                      <span className="block text-[12px] text-muted">
                        {row.by}, {stamp(row.at)}
                      </span>
                    </span>
                    <Button onClick={() => setDraft({ ...row.config, version: saved.version })}>
                      <History size={13} /> Load
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        </div>
      </div>
    </div>
  )
}
