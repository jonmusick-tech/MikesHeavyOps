import { Mic } from 'lucide-react'
import { useState } from 'react'
import { Notice, Stat, StatBand } from '../components/bits'
import { Button, EmptyState, PageHeader, StatusPill, TextInput } from '../components/ui'
import { useUi } from '../components/uiContext'
import { stamp } from '../lib/format'
import { decisionFor, KIND_LABEL, openFields } from '../lib/voice/apply'
import { useStore } from '../store/context'

export function VoiceLog() {
  const { state } = useStore()
  const { openVoice } = useUi()
  const [query, setQuery] = useState('')
  const [onlyOpen, setOnlyOpen] = useState(false)
  const q = query.trim().toLowerCase()
  const rows = [...state.voiceLog]
    .reverse()
    .filter((row) => !onlyOpen || openFields(row).length > 0)
    .filter((row) => !q || `${row.rawTranscript} ${row.pairedEnglish} ${row.pairedSpanish} ${row.authorName}`.toLowerCase().includes(q))
  const waiting = state.voiceLog.reduce((sum, row) => sum + openFields(row).length, 0)
  const flags = state.voiceLog.reduce((sum, row) => sum + row.flags.length, 0)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Voice Evidence Log"
        subtitle="Exact words, both languages, and every decision. Nothing here can be edited or deleted"
        actions={
          <Button tone="amber" className="min-h-11" onClick={() => openVoice()}>
            <Mic size={16} /> Speak a note
          </Button>
        }
      />
      <StatBand>
        <Stat label="Notes on file" value={String(state.voiceLog.length)} />
        <Stat label="Waiting for a decision" value={String(waiting)} tone={waiting ? 'warn' : 'good'} />
        <Stat label="Possible mishearings caught" value={String(flags)} />
        <Stat label="Notes with Spanish" value={String(state.voiceLog.filter((row) => row.detectedLang !== 'en').length)} />
      </StatBand>
      <div className="flex flex-wrap gap-2">
        <TextInput className="min-h-11 !w-full sm:!w-80" placeholder="Search either language" value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Search voice notes" />
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5 accent-amber" checked={onlyOpen} onChange={(event) => setOnlyOpen(event.target.checked)} />
          Only notes that need a decision
        </label>
      </div>
      {rows.length === 0 ? <EmptyState title="No matching notes" detail="Speak a note, or play one of the sample jobsite notes." /> : null}
      <div className="space-y-3">
        {rows.map((row) => {
          const open = openFields(row).length
          return (
            <article key={row.id} className={`rounded-md border bg-white p-3 ${open ? 'border-amber' : 'border-line'}`} data-testid="voice-record">
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b className="text-navy">{row.authorName}</b>
                <span className="tabular text-muted">{stamp(row.timestampIso)}</span>
                <StatusPill label={row.detectedLang === 'mixed' ? 'EN + ES' : row.detectedLang} tone="navy" />
                <span className="text-muted">{state.jobs.find((job) => job.id === row.jobId)?.number}</span>
                <span className="ml-auto">{open ? <StatusPill label={`${open} to decide`} tone="warn" /> : <StatusPill label="Settled" tone="good" />}</span>
              </div>
              <p className="mt-2 text-[15px] leading-relaxed">“{row.rawTranscript}”</p>
              {row.detectedLang !== 'en' ? <p className="mt-1 text-sm text-muted">{row.pairedEnglish}</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {row.distilledFields.map((field) => {
                  const decision = decisionFor(row, field.id)
                  return <StatusPill key={field.id} label={`${KIND_LABEL[field.kind].en}${decision ? (decision.status === 'dismissed' ? ' dismissed' : ' posted') : ''}`} tone={decision ? (decision.status === 'dismissed' ? 'muted' : 'good') : 'warn'} />
                })}
                <Button className="ml-auto min-h-10" onClick={() => openVoice({ recordId: row.id })}>
                  {open ? 'Review' : 'Open'}
                </Button>
              </div>
            </article>
          )
        })}
      </div>
      <Notice>Fields and flags come from local rules in this browser. A hosted speech and language model can replace them without changing this screen.</Notice>
    </div>
  )
}
