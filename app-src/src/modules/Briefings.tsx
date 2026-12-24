import { useState } from 'react'
import { BriefingBody, BriefingCard } from '../components/BriefingCard'
import { PageHeader, Panel } from '../components/ui'
import { stamp } from '../lib/format'
import { HARNESS_IDS, ROLE_HARNESS } from '../lib/harness'
import { useStore } from '../store/context'
import type { Capability, HarnessId } from '../typesOps'

/** Reading another tier's brief needs the permission that already guards the numbers inside it. */
const NEEDS: Record<HarnessId, Capability> = { worker: 'do.flag', 'site-boss': 'view.crews', super: 'view.lookahead', pm: 'see.margin', admin: 'do.admin' }

export function Briefings() {
  const { state, dispatch, can } = useStore()
  const own = ROLE_HARNESS[state.previewRole]
  const open = HARNESS_IDS.filter((id) => id === own || can(NEEDS[id]))
  const [picked, setPicked] = useState<HarnessId>(own)
  const id = open.includes(picked) ? picked : own
  const config = state.harness[id]
  const lang = id === 'worker' ? state.workerLang : 'en'
  const history = state.briefings.filter((row) => row.harnessId === id)

  return (
    <div className="space-y-4">
      <PageHeader title="Briefings" subtitle="What each role needs to know, pulled from the live board" />
      <div className="flex flex-wrap gap-2" role="tablist">
        {open.map((item) => (
          <button key={item} type="button" role="tab" aria-selected={id === item} onClick={() => setPicked(item)} className={`min-h-11 rounded-md border-2 px-3 text-sm font-bold ${id === item ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy'}`} data-testid={`brief-tab-${item}`}>
            {state.harness[item].role}
          </button>
        ))}
        {id === 'worker' ? (
          <button type="button" className="min-h-11 rounded-md border-2 border-line bg-white px-3 text-sm font-bold" onClick={() => dispatch({ type: 'setWorkerLang', lang: lang === 'es' ? 'en' : 'es' })}>
            {lang === 'es' ? 'English' : 'Español'}
          </button>
        ) : null}
      </div>
      <BriefingCard harnessId={id} lang={lang} />
      <Panel title="Schedule">
        <p className="text-sm">{config.purpose}</p>
        <ul className="mt-2 space-y-1 text-sm">
          {config.cadences.map((row) => (
            <li key={row.id} className={row.enabled ? '' : 'text-muted line-through'}>
              {row.label}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[13px] text-muted">In this demo a brief is written when you open it. Sending on a schedule runs on the backend.</p>
      </Panel>
      {history.length ? (
        <Panel title="Saved versions">
          <div className="space-y-2">
            {history.slice(0, 8).map((row) => (
              <details key={row.id} className="rounded border border-line p-2">
                <summary className="cursor-pointer text-sm font-semibold">
                  {row.title}, saved {stamp(row.at)}
                </summary>
                <div className="mt-2">
                  <BriefingBody briefing={row} lang={lang} />
                </div>
              </details>
            ))}
          </div>
        </Panel>
      ) : null}
    </div>
  )
}
