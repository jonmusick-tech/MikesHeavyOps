import { Mic, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { meterVoice, spendStatus } from '../lib/economics'
import { reporterCrewId, reporterOf } from '../lib/flags'
import { workdayToday } from '../lib/format'
import { demoScripts, type DemoScript } from '../lib/voice/demos'
import { buildVoiceRecord } from '../lib/voice/record'
import { adapters, apiMode, type SpeechSession } from '../services/adapters'
import { useStore } from '../store/context'
import type { Lang } from '../typesOps'
import { AttachButtons, EvidenceStrip } from './Evidence'
import { Sheet } from './Sheet'
import { Button } from './ui'
import type { VoiceRequest } from './uiContext'
import { useGeoTag } from './useGeoTag'
import { VoiceReview } from './VoiceReview'

export function VoiceCapture({ request, onClose }: { request: VoiceRequest; onClose: () => void }) {
  const { state, dispatch, job } = useStore()
  const reporter = reporterOf(state)
  const spanish = state.previewRole === 'Day Worker' && state.workerLang === 'es'
  const [lang, setLang] = useState<Lang>(spanish ? 'es' : 'en')
  const [recordId, setRecordId] = useState(request.recordId ?? '')
  const [text, setText] = useState('')
  const [interim, setInterim] = useState('')
  const [error, setError] = useState('')
  const [listening, setListening] = useState(false)
  const [playing, setPlaying] = useState<DemoScript | null>(null)
  const [shown, setShown] = useState(0)
  const [sorting, setSorting] = useState(false)
  const [files, setFiles] = useState<string[]>([])
  const { geo, note } = useGeoTag()
  const session = useRef<SpeechSession | null>(null)
  const startedAt = useRef(0)
  const spokenMs = useRef(0)
  const confidence = useRef<number[]>([])
  const scripts = useMemo(() => demoScripts(state), [state])
  const supported = adapters.speech.isSupported()
  const record = state.voiceLog.find((row) => row.id === recordId)
  const t = (en: string, es: string) => (spanish ? es : en)

  const crewId = reporterCrewId(state)
  const today = workdayToday()
  const fallbackTask = state.tasks.find((row) => row.crewId === crewId && row.date === today && row.status !== 'done')
  const taskId = request.taskId ?? ''
  const jobId = request.jobId ?? state.tasks.find((row) => row.id === taskId)?.jobId ?? fallbackTask?.jobId ?? job?.id ?? ''

  useEffect(() => () => session.current?.stop(), [])

  const finish = async (transcript: string, opts: { noise: number; engine: string; seconds: number; script?: DemoScript }) => {
    const clean = transcript.trim()
    if (!clean) return
    // Scripted notes are about the pipe crew's day, so they attach to that task and foreman when nobody more specific is speaking.
    const takt = opts.script ? state.tasks.find((row) => row.id === state.optimizer.takt.taskId) : undefined
    const crew = state.crews.find((row) => row.id === takt?.crewId)
    const author = opts.script && state.previewRole !== 'Day Worker' ? state.rateBook.employees.find((row) => row.id === crew?.foremanId) : undefined
    const input = {
      state,
      transcript: clean,
      jobId: takt?.jobId ?? jobId,
      taskId: opts.script?.id === 'pour' ? '' : (taskId || (takt?.id ?? '')),
      authorId: author?.id ?? reporter.id,
      authorName: author?.name ?? reporter.name,
      authorRole: author ? 'Site Boss' : reporter.role,
      noiseScore: opts.noise,
      engine: opts.engine,
      audioSeconds: opts.seconds,
      attachmentIds: files,
      geo: author ? null : geo,
      timestampIso: new Date().toISOString(),
      pair: opts.script ? { en: opts.script.en, es: opts.script.es } : undefined,
    }
    setSorting(true)
    // A service that is down must never cost anyone their note, so the local rules stand in.
    const reading = await adapters.intelligence.distill(input).catch(() => undefined)
    const next = buildVoiceRecord(input, reading ? { ...reading, cloud: reading.engine !== 'rules' } : undefined)
    setSorting(false)
    dispatch({ type: 'appendVoice', record: next })
    for (const id of files) dispatch({ type: 'linkAttachment', id, links: { voiceId: next.id, jobId: next.jobId } })
    if (!apiMode) dispatch({ type: 'meter', events: meterVoice(state.previewRole, opts.seconds, clean.length, spendStatus(state.usage, state.spendCaps).level) })
    setRecordId(next.id)
  }

  const start = () => {
    setError('')
    setListening(true)
    startedAt.current = Date.now()
    session.current = adapters.speech.start(lang, {
      onInterim: setInterim,
      onFinal: (chunk, score) => {
        confidence.current.push(score)
        setText((prev) => `${prev} ${chunk}`.trim())
      },
      onError: setError,
      onEnd: () => {
        spokenMs.current += Date.now() - startedAt.current
        setListening(false)
        setInterim('')
      },
    })
  }

  const play = (script: DemoScript) => {
    session.current?.stop()
    setPlaying(script)
    setShown(0)
  }

  const words = playing?.raw.split(' ') ?? []
  const playedOut = playing !== null && shown >= words.length
  useEffect(() => {
    if (!playing) return
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (calm || shown >= words.length) {
      const id = window.setTimeout(() => {
        void finish(playing.raw, { noise: playing.noise, engine: 'Demo simulator, scripted noisy-site note', seconds: Math.round(words.length / 2.4), script: playing })
        setPlaying(null)
      }, calm ? 0 : 220)
      return () => window.clearTimeout(id)
    }
    const id = window.setTimeout(() => setShown((value) => value + 2), 28)
    return () => window.clearTimeout(id)
    // `finish` reads the latest render's state, which is what a finished note should use.
    // oxlint-disable-next-line react/exhaustive-deps
  }, [playing, shown])

  if (record) {
    return (
      <Sheet
        title={t('Check and post', 'Revisa y registra')}
        subtitle={`${record.authorName}, ${state.jobs.find((row) => row.id === record.jobId)?.number ?? ''}`}
        onClose={onClose}
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {request.target ? (
              <Button
                tone="amber"
                className="min-h-11"
                onClick={() => {
                  request.target?.onText(record.pairedEnglish)
                  onClose()
                }}
              >
                {`Insert into ${request.target.label}`}
              </Button>
            ) : null}
            {!request.recordId ? (
              <Button
                className="min-h-11"
                onClick={() => {
                  setRecordId('')
                  setText('')
                  setFiles([])
                  spokenMs.current = 0
                  confidence.current = []
                }}
              >
                <Mic size={15} /> {t('Another note', 'Otra nota')}
              </Button>
            ) : null}
            <Button tone="navy" className="ml-auto min-h-11" onClick={onClose}>
              {t('Done', 'Listo')}
            </Button>
          </div>
        }
      >
        <VoiceReview record={record} spanish={spanish} />
      </Sheet>
    )
  }

  return (
    <Sheet title={t('Speak a note', 'Graba una nota')} subtitle={t('Say it all at once. It gets sorted for you', 'Dilo todo de una vez. Aquí se ordena')} onClose={onClose}>
      <div className="space-y-4">
        <section className="rounded-lg bg-navy p-4 text-white">
          <div className="flex justify-center gap-2" role="group" aria-label={t('Language', 'Idioma')}>
            {(
              [
                ['en', 'English'],
                ['es', 'Español'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" disabled={listening} aria-pressed={lang === id} onClick={() => setLang(id)} className={`min-h-11 rounded-md border px-4 text-sm font-bold ${lang === id ? 'border-amber bg-amber text-[#1a1406]' : 'border-white/30 text-white'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="mt-4 flex flex-col items-center">
            <button
              type="button"
              onClick={() => (listening ? session.current?.stop() : start())}
              disabled={!supported || playing !== null}
              className={`grid h-28 w-28 place-items-center rounded-full text-[#1a1406] disabled:opacity-40 ${listening ? 'mic-live bg-[#ff8f80]' : 'bg-amber'}`}
              aria-label={listening ? t('Stop', 'Parar') : t('Start talking', 'Empezar a hablar')}
            >
              {listening ? <Square size={40} fill="currentColor" /> : <Mic size={48} />}
            </button>
            <p className="mt-2 text-sm font-semibold">
              {listening ? t('Listening. Tap to stop', 'Escuchando. Toca para parar') : playing ? t('Playing a jobsite note', 'Reproduciendo nota') : supported ? t('Tap and talk. Pauses are fine', 'Toca y habla. Puedes hacer pausas') : t('This browser has no speech input. Type, or try a sample below', 'Este navegador no reconoce voz. Escribe o usa un ejemplo')}
            </p>
          </div>
          {playing ? (
            <div className="mt-3">
              <div className="flex h-8 items-end justify-center gap-1" aria-hidden="true">
                {Array.from({ length: 28 }, (_, i) => (
                  <span key={i} className="w-1.5 rounded-sm bg-amber" style={{ height: `${18 + ((i * 37 + shown * 23) % 82) * playing.noise}%` }} />
                ))}
              </div>
              <p className="mt-2 text-center text-[12px] text-[#a9bccd]">{playing.db} dBA, {playing.scene.toLowerCase()}</p>
              <p className="mt-2 min-h-20 text-[15px]">{words.slice(0, shown).join(' ')}{playedOut ? '' : ' …'}</p>
            </div>
          ) : null}
        </section>

        {error ? <p className="rounded-md border border-bad bg-[#fdecea] px-3 py-2 text-sm text-bad" role="alert">{error}</p> : null}

        {!playing ? (
          <>
            <section>
              <label className="block">
                <span className="mb-1 block text-[13px] font-bold text-navy">{t('What was said', 'Lo que se dijo')}</span>
                <textarea className="input min-h-24 text-[15px]" value={interim ? `${text} ${interim}`.trim() : text} readOnly={listening} onChange={(event) => setText(event.target.value)} placeholder={t('Your words show up here. You can also type or paste.', 'Tus palabras salen aquí. También puedes escribir.')} data-testid="voice-text" />
              </label>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button
                  tone="amber"
                  className="min-h-11"
                  disabled={!text.trim() || listening || sorting}
                  onClick={() => {
                    const scores = confidence.current
                    const average = scores.length ? scores.reduce((sum, row) => sum + row, 0) / scores.length : 0.95
                    void finish(text, { noise: Math.max(0, Math.min(1, 1 - average)), engine: scores.length ? adapters.speech.label : 'Typed', seconds: Math.round(spokenMs.current / 1000) })
                  }}
                >
                  {sorting ? t('Sorting…', 'Ordenando…') : t('Sort this note', 'Ordenar nota')}
                </Button>
                <AttachButtons geo={geo} links={{ jobId, taskId }} onAdded={(id) => setFiles((prev) => [...prev, id])} labels={[t('Photo or video', 'Foto o video'), t('File', 'Archivo')]} />
              </div>
              <p className="mt-2 text-[12px] text-muted">{t(note.en, note.es)}</p>
              <div className="mt-2 empty:hidden">
                <EvidenceStrip ids={files} />
              </div>
            </section>

            <section>
              <h3 className="text-[13px] font-bold text-navy">{t('No mic? Play a real jobsite note', '¿Sin micrófono? Prueba un ejemplo')}</h3>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {scripts.map((script) => (
                  <button key={script.id} type="button" onClick={() => play(script)} className="rounded-md border border-line bg-white p-3 text-left hover:border-amber hover:bg-[#fff8e1]" data-testid={`demo-${script.id}`}>
                    <span className="flex items-center justify-between gap-2 text-[14px] font-bold text-navy">
                      {script.title}
                      <span className="shrink-0 rounded bg-navy px-1.5 py-0.5 text-[11px] text-white">{script.lang === 'mixed' ? 'EN + ES' : script.lang.toUpperCase()}</span>
                    </span>
                    <span className="tabular mt-0.5 block text-[12px] text-muted">
                      {script.scene}, {script.db} dBA
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </Sheet>
  )
}
