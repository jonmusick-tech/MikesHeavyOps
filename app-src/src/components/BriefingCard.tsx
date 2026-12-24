import { RefreshCw } from 'lucide-react'
import { useMemo } from 'react'
import { stamp } from '../lib/format'
import { buildBriefing } from '../lib/harness'
import { toast } from '../lib/toast'
import { adapters } from '../services/adapters'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { Briefing, HarnessId, Lang } from '../typesOps'
import { Button } from './ui'

const TONE = { info: 'border-l-[#8aa0b5]', good: 'border-l-good', warn: 'border-l-warn', bad: 'border-l-bad' }

export function BriefingBody({ briefing, lang = 'en' }: { briefing: Briefing; lang?: Lang }) {
  const sections = [...new Set(briefing.lines.map((row) => row.section))]
  if (!sections.length) return <p className="text-sm text-muted">Nothing crossed a threshold. That is the brief.</p>
  return (
    <div className="grid gap-x-6 gap-y-3 md:grid-cols-2">
      {sections.map((section) => (
        <div key={section}>
          <h3 className="mb-1 text-[13px] font-bold text-navy">{section}</h3>
          <ul className="space-y-1.5">
            {briefing.lines
              .filter((row) => row.section === section)
              .map((row, i) => (
                <li key={i} className={`border-l-4 pl-2 text-[14px] leading-snug ${TONE[row.tone]}`}>
                  {lang === 'es' ? row.textEs : row.text}
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

/** Live brief for one harness, with a button that files it in the history. */
export function BriefingCard({ harnessId, lang }: { harnessId: HarnessId; lang?: Lang }) {
  const { state, dispatch } = useStore()
  const { cascade, forecast, risks } = useOps()
  const live = useMemo(() => buildBriefing(state, harnessId, { cascade, forecast, risks }, 'on demand'), [state, harnessId, cascade, forecast, risks])
  return (
    <section className="panel" data-testid={`briefing-${harnessId}`}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-2">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-[17px] font-bold text-navy">{lang === 'es' ? live.titleEs : live.title}</h2>
          <p className="text-[12px] text-muted">
            Written by local rules, harness v{live.harnessVersion}, {stamp(live.at)}
          </p>
        </div>
        <Button
          onClick={() => {
            void adapters.briefings
              .generate(live)
              .catch(() => live)
              .then((briefing) => {
                dispatch({ type: 'addBriefing', briefing })
                toast('Saved to briefing history.')
              })
          }}
        >
          <RefreshCw size={13} /> Save this version
        </Button>
      </header>
      <div className="p-3">
        <BriefingBody briefing={live} lang={lang} />
      </div>
    </section>
  )
}
