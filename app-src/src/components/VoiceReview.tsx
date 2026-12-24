import { Check, ChevronDown, Pencil, X } from 'lucide-react'
import { useState } from 'react'
import { reporterOf } from '../lib/flags'
import { stamp } from '../lib/format'
import { geoLabel } from '../lib/location'
import { toast } from '../lib/toast'
import { applyField, currentValues, decisionFor, FIELD_INPUTS, KIND_LABEL, openFields, pendingFlags, summarize, summarizeEs } from '../lib/voice/apply'
import { useStore } from '../store/context'
import type { DistilledField, FieldValues, FlagOption, TranscriptFlag, VoiceRecord } from '../typesOps'
import { EvidenceStrip } from './Evidence'
import { Button, StatusPill } from './ui'

const FLAG_TONE: Record<TranscriptFlag['kind'], string> = {
  number: 'bg-[#ffe08a]', unit: 'bg-[#ffe08a]', meridiem: 'bg-[#ffe08a]', name: 'bg-[#ffe08a]', equipment: 'bg-[#ffe08a]', task: 'bg-[#ffe08a]', homophone: 'bg-[#ffd2b8]', glossary: 'bg-[#cfe6f7]',
}

function reasonFor(flag: TranscriptFlag, spanish: boolean | undefined): string {
  if (!spanish) return flag.reason
  const labels = flag.options.map((row) => row.label)
  switch (flag.kind) {
    case 'number':
      return `${labels.join(' y ')} suenan igual con ruido`
    case 'unit':
      return 'Revisa la unidad. La cantera vende la grava por tonelada'
    case 'meridiem':
      return 'No se dijo si es AM o PM'
    case 'name':
      return 'Es el nombre más parecido en la lista'
    case 'equipment':
      return labels.length > 1 ? 'Más de una máquina coincide' : 'Se reconoció por el modelo, no por el número'
    case 'task':
      return 'No quedó clara la tarea'
    default:
      return flag.reason
  }
}

function RawText({ record }: { record: VoiceRecord }) {
  const parts: { text: string; flag?: TranscriptFlag }[] = []
  let at = 0
  for (const flag of [...record.flags].filter((row) => row.end > row.start).sort((a, b) => a.start - b.start)) {
    if (flag.start < at) continue
    parts.push({ text: record.rawTranscript.slice(at, flag.start) }, { text: record.rawTranscript.slice(flag.start, flag.end), flag })
    at = flag.end
  }
  parts.push({ text: record.rawTranscript.slice(at) })
  return (
    <p className="text-[15px] leading-relaxed" data-testid="raw-transcript">
      {parts.map((part, i) =>
        part.flag ? (
          <mark key={i} className={`rounded px-0.5 ${FLAG_TONE[part.flag.kind]}`} title={part.flag.reason}>
            {part.text}
            {part.flag.kind === 'homophone' || part.flag.kind === 'glossary' ? <span className="text-[12px] font-semibold text-muted"> ({part.flag.suggestion})</span> : null}
          </mark>
        ) : (
          <span key={i}>{part.text}</span>
        ),
      )}
    </p>
  )
}

export function VoiceReview({ record, spanish }: { record: VoiceRecord; spanish?: boolean }) {
  const { state, dispatch, can } = useStore()
  const showMoney = can('see.margin')
  const [tab, setTab] = useState<'raw' | 'en' | 'es'>('raw')
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<FieldValues>({})
  const by = reporterOf(state).name
  const t = (en: string, es: string) => (spanish ? es : en)
  const settled = new Set(record.resolutions.map((row) => row.flagId))
  const asks = record.flags.filter((flag) => flag.confirm)
  const open = openFields(record)
  const ready = open.filter((field) => pendingFlags(record, field.id).length === 0)

  const resolve = (flag: TranscriptFlag, option: FlagOption) => {
    dispatch({ type: 'resolveVoice', recordId: record.id, resolution: { at: new Date().toISOString(), by, flagId: flag.id, value: option.value } })
  }

  const decide = (field: DistilledField, status: 'accepted' | 'edited' | 'dismissed', values: FieldValues): boolean => {
    const at = new Date().toISOString()
    if (status === 'dismissed') {
      return dispatch({ type: 'decideVoice', recordId: record.id, decision: { at, by, fieldId: field.id, status, values } })
    }
    const result = applyField(state, record, field, values)
    if (typeof result === 'string') {
      toast(result, 'warn')
      return false
    }
    for (const action of result.actions) if (!dispatch(action)) return false
    dispatch({ type: 'decideVoice', recordId: record.id, decision: { at, by, fieldId: field.id, status, values, ref: result.ref } })
    return true
  }

  const acceptReady = () => {
    const done = ready.filter((field) => decide(field, 'accepted', currentValues(record, field))).length
    if (done) toast(t(`${done} item${done === 1 ? '' : 's'} posted.`, `${done} registrado${done === 1 ? '' : 's'}.`))
  }

  return (
    <div className="space-y-3">
      <section className="panel p-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex rounded border border-line bg-well p-0.5" role="tablist">
            {(
              [
                ['raw', t('Exact words', 'Palabras exactas')],
                ['en', 'English'],
                ['es', 'Español'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`rounded px-2.5 py-1.5 text-[12px] font-semibold ${tab === id ? 'bg-navy text-white' : 'text-ink'}`}>
                {label}
              </button>
            ))}
          </div>
          <span className="tabular text-[12px] text-muted">
            {stamp(record.timestampIso)} · {t('noise', 'ruido')} {Math.round(record.noiseScore * 100)}%
          </span>
        </div>
        {tab === 'raw' ? <RawText record={record} /> : <p className="text-[15px] leading-relaxed">{tab === 'en' ? record.pairedEnglish : record.pairedSpanish}</p>}
        {tab !== 'raw' && record.pairedSource === 'glossary' ? <p className="mt-2 text-[12px] text-muted">{t('Word-by-word gloss from the local glossary, not a full translation.', 'Glosa palabra por palabra, no es traducción completa.')}</p> : null}
        <div className="mt-2 empty:hidden">
          <EvidenceStrip ids={record.attachmentIds} />
        </div>
      </section>

      {asks.length ? (
        <section className="rounded-md border-2 border-amber bg-[#fff8e1] p-3" data-testid="voice-flags">
          <h3 className="text-sm font-bold text-navy">{t('Did I hear that right?', '¿Escuché bien?')}</h3>
          <div className="mt-2 space-y-3">
            {asks.map((flag) => {
              const chosen = record.resolutions.filter((row) => row.flagId === flag.id).pop()
              return (
                <div key={flag.id}>
                  <div className="text-[13px]">
                    {flag.heard ? <b>“{flag.heard}”</b> : <b>{t('Which task?', '¿Cuál tarea?')}</b>} <span className="text-muted">{reasonFor(flag, spanish)}.</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {flag.options.map((option) => (
                      <button
                        key={String(option.value)}
                        type="button"
                        disabled={Boolean(chosen)}
                        onClick={() => resolve(flag, option)}
                        className={`min-h-11 rounded-md border-2 px-3 text-[14px] font-bold ${chosen?.value === option.value ? 'border-good bg-good text-white' : chosen ? 'border-line bg-white text-muted opacity-60' : 'border-navy bg-white text-navy hover:bg-amber'}`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      ) : null}

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-navy">{t('Suggested entries', 'Registros sugeridos')}</h3>
          {ready.length > 1 ? (
            <Button tone="navy" onClick={acceptReady}>
              <Check size={14} /> {t(`Accept ${ready.length} ready`, `Aceptar ${ready.length} listos`)}
            </Button>
          ) : null}
        </div>
        {record.distilledFields.length === 0 ? <p className="text-sm text-muted">{t('Nothing to fill in. The note is saved.', 'Nada que llenar. La nota quedó guardada.')}</p> : null}
        <div className="space-y-2">
          {record.distilledFields.map((field) => {
            const decision = decisionFor(record, field.id)
            const values = decision?.values ?? currentValues(record, field)
            const waiting = pendingFlags(record, field.id).filter((flag) => !settled.has(flag.id))
            const isEditing = editing === field.id
            return (
              <article key={field.id} className={`rounded-md border bg-white p-3 ${decision ? 'border-line opacity-80' : waiting.length ? 'border-amber' : 'border-navy-3'}`} data-testid={`chip-${field.kind}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill label={KIND_LABEL[field.kind][spanish ? 'es' : 'en']} tone="navy" />
                  {decision ? (
                    <StatusPill label={decision.status === 'dismissed' ? t('Dismissed', 'Descartado') : `${t('Posted', 'Registrado')}${decision.ref ? `: ${decision.ref}` : ''}`} tone={decision.status === 'dismissed' ? 'muted' : 'good'} />
                  ) : waiting.length ? (
                    <StatusPill label={t('Confirm above first', 'Confirma arriba')} tone="warn" />
                  ) : (
                    <span className="tabular text-[12px] text-muted">{Math.round(field.confidence * 100)}% {t('sure', 'seguro')}</span>
                  )}
                </div>
                {isEditing ? (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    {FIELD_INPUTS[field.kind].filter((input) => showMoney || !/amount|contractValue|hourlyRate/.test(input.key)).map((input) => (
                      <label key={input.key} className={input.key === 'note' || input.key === 'title' ? 'sm:col-span-2' : ''}>
                        <span className="mb-1 block text-[12px] font-semibold text-muted">{input.label}</span>
                        <FieldEditor input={input} value={draft[input.key] ?? ''} onChange={(value) => setDraft({ ...draft, [input.key]: value })} />
                      </label>
                    ))}
                  </div>
                ) : (
                  <p className="mt-1.5 text-[14px] font-medium">{field.kind === 'change-order' && !showMoney && !spanish ? summarize(field.kind, values, state).replace(/, about \$.*$/, '. The office prices it.') : field.kind === 'diary' ? (spanish ? record.pairedSpanish : String(values.note)) : (spanish ? summarizeEs : summarize)(field.kind, values, state)}</p>
                )}
                {!decision ? (
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {isEditing ? (
                      <>
                        <Button
                          tone="amber"
                          className="min-h-11"
                          onClick={() => {
                            if (decide(field, 'edited', draft)) setEditing(null)
                          }}
                        >
                          <Check size={15} /> {t('Save and post', 'Guardar')}
                        </Button>
                        <Button className="min-h-11" onClick={() => setEditing(null)}>
                          {t('Cancel', 'Cancelar')}
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button tone="amber" className="min-h-11" disabled={waiting.length > 0} onClick={() => decide(field, 'accepted', values) && toast(t('Posted.', 'Registrado.'))}>
                          <Check size={15} /> {t('Accept', 'Aceptar')}
                        </Button>
                        <Button
                          className="min-h-11"
                          onClick={() => {
                            setDraft(values)
                            setEditing(field.id)
                          }}
                        >
                          <Pencil size={14} /> {t('Edit', 'Editar')}
                        </Button>
                        <Button className="min-h-11" onClick={() => decide(field, 'dismissed', values)}>
                          <X size={15} /> {t('Dismiss', 'Descartar')}
                        </Button>
                      </>
                    )}
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      </section>

      <details className="text-[12px] text-muted">
        <summary className="flex cursor-pointer items-center gap-1 font-semibold">
          <ChevronDown size={13} /> {t('How this was read', 'Cómo se interpretó')}
        </summary>
        <p className="mt-1">
          {t('Speech', 'Voz')}: {record.engine}. {t('Fields and flags come from local rules in this browser, not a cloud model. The exact words above are stored once and never edited. Every tap here is added to the audit log.', 'Los campos y avisos vienen de reglas locales en este navegador, no de un modelo en la nube. Las palabras exactas se guardan una vez y nunca se editan.')} {t('Location', 'Ubicación')}: {geoLabel(record.geo)}. ID {record.id}.
        </p>
      </details>
    </div>
  )
}

function FieldEditor({ input, value, onChange }: { input: (typeof FIELD_INPUTS)[DistilledField['kind']][number]; value: string | number; onChange: (value: string | number) => void }) {
  const { state } = useStore()
  const pick = (rows: { id: string; label: string }[]) => (
    <select className="input min-h-11" value={String(value)} onChange={(event) => onChange(event.target.value)}>
      <option value="">Choose</option>
      {rows.map((row) => (
        <option key={row.id} value={row.id}>
          {row.label}
        </option>
      ))}
    </select>
  )
  if (input.type === 'task') return pick(state.tasks.filter((row) => row.status !== 'done').map((row) => ({ id: row.id, label: row.title })))
  if (input.type === 'employee') return pick(state.rateBook.employees.map((row) => ({ id: row.id, label: row.name })))
  if (input.type === 'equipment') return pick(state.equipment.map((row) => ({ id: row.id, label: `${row.code} · ${row.name}` })))
  if (input.type === 'crew') return pick(state.crews.map((row) => ({ id: row.id, label: row.name })))
  if (input.type === 'choice') return pick((input.choices ?? []).map((row) => ({ id: row, label: row })))
  return <input className="input min-h-11" type={input.type} step="any" value={value} onChange={(event) => onChange(input.type === 'number' ? Number(event.target.value) : event.target.value)} />
}
