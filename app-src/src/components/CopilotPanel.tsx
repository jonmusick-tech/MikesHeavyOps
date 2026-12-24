import { useMemo, useState } from 'react'
import { getActiveProvider } from '../services/localRulesProvider'
import type { CopilotAnswer, DiagnosticFinding } from '../services/aiProvider'
import { useStore } from '../store/context'
import type { RouteId } from '../types'
import { Button, StatusPill } from './ui'

const PROMPTS = ['What is slipping this week?', 'Any open quality flags?', 'Which jobs are over budget?', 'Summarize our open bids', 'Any fleet issues?', 'Any dispatch conflicts?']

export function CopilotPanel({
  onJump,
  compact = false,
}: {
  onJump: (route: RouteId, extras?: { estimateId?: string; jobId?: string }) => void
  compact?: boolean
}) {
  const { state } = useStore()
  const provider = getActiveProvider()
  const findings = useMemo(() => provider.analyze(state), [provider, state])
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState<CopilotAnswer | null>(null)
  const [busy, setBusy] = useState(false)

  const ask = async (text: string) => {
    setBusy(true)
    const next = await provider.ask(state, text)
    setAnswer(next)
    setQuestion(text)
    setBusy(false)
  }

  const alerts = findings.filter((row) => row.severity === 'alert').length
  const watches = findings.filter((row) => row.severity === 'watch').length

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill label={provider.status} tone="good" />
        <span className="text-[12px] text-[#526170]">
          {alerts} alert{alerts === 1 ? '' : 's'} · {watches} watch item{watches === 1 ? '' : 's'}
        </span>
      </div>

      {!compact ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <SummaryCard label="Bid risk" count={findings.filter((row) => row.area === 'bid').length} />
          <SummaryCard label="Job cost radar" count={findings.filter((row) => row.area === 'job').length} />
          <SummaryCard label="Dispatch & fleet" count={findings.filter((row) => row.area === 'dispatch' || row.area === 'fleet' || row.area === 'safety').length} />
        </div>
      ) : null}

      <div>
        <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#526170]">Ask the workspace</div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            className="input"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') void ask(question)
            }}
            placeholder="What is slipping this week?"
            aria-label="Ask Copilot"
          />
          <Button tone="amber" onClick={() => void ask(question)} disabled={busy}>
            {busy ? 'Checking…' : 'Ask'}
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="rounded border border-[#cbd3db] bg-white px-2 py-1 text-[11px] text-[#1c2834] hover:bg-[#fff4d6]"
              onClick={() => void ask(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>
      </div>

      {answer ? (
        <div className="rounded border border-[#cbd3db] bg-white p-3">
          <div className="text-sm font-semibold text-[#0b1c2c]">{answer.title}</div>
          <pre className="mt-1 whitespace-pre-wrap font-sans text-sm text-[#1c2834]">{answer.body}</pre>
        </div>
      ) : null}

      <FindingList
        title="Bid Risk & Margin Audit"
        rows={(answer?.findings ?? findings).filter((row) => row.area === 'bid')}
        empty="No thin margins, missing markup, or concentrated bid items on open estimates."
        onJump={onJump}
      />
      <FindingList
        title="Job Cost Overrun Radar"
        rows={(answer?.findings ?? findings).filter((row) => row.area === 'job')}
        empty="No cost codes are projecting over budget on the current jobs."
        onJump={onJump}
      />
      <FindingList
        title="Dispatch & Fleet Health Check"
        rows={(answer?.findings ?? findings).filter((row) => row.area === 'dispatch' || row.area === 'fleet' || row.area === 'safety')}
        empty="No double-bookings, down units on the board, overdue PMs, or failed inspections without work orders."
        onJump={onJump}
      />
    </div>
  )
}

function SummaryCard({ label, count }: { label: string; count: number }) {
  return (
    <div className="rounded border border-[#cbd3db] bg-white px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#526170]">{label}</div>
      <div className="tabular text-lg font-semibold text-[#0b1c2c]">{count}</div>
    </div>
  )
}

function FindingList({
  title,
  rows,
  empty,
  onJump,
}: {
  title: string
  rows: DiagnosticFinding[]
  empty: string
  onJump: (route: RouteId, extras?: { estimateId?: string; jobId?: string }) => void
}) {
  return (
    <div>
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#526170]">{title}</div>
      {rows.length === 0 ? (
        <div className="rounded border border-[#cbd3db] bg-[#e8f6ee] px-3 py-2 text-sm text-[#1f7a4d]">{empty}</div>
      ) : (
        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.id} className="rounded border border-[#cbd3db] bg-white px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill label={row.severity} tone={row.severity === 'alert' ? 'bad' : row.severity === 'watch' ? 'warn' : 'navy'} />
                <div className="text-sm font-semibold text-[#0b1c2c]">{row.title}</div>
              </div>
              <p className="mt-1 text-sm text-[#526170]">{row.detail}</p>
              {row.action ? <p className="mt-1 text-[12px] text-[#1c2834]">{row.action}</p> : null}
              {row.link ? (
                <button
                  type="button"
                  className="mt-2 text-[12px] font-semibold text-[#0b1c2c] underline"
                  onClick={() => onJump(row.link!.route, { estimateId: row.link?.estimateId, jobId: row.link?.jobId })}
                >
                  {row.link.label}
                </button>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
