import { AlertTriangle, Mic, Ruler, ShieldAlert, Undo2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { autoSeverity, buildFlag, FLAG_KINDS, flagOwner, reporterCrewId, reporterOf, SLA_HOURS } from '../lib/flags'
import { workdayToday } from '../lib/format'
import { toast } from '../lib/toast'
import { adapters, type SpeechSession } from '../services/adapters'
import { useStore } from '../store/context'
import type { FlagReportKind, FlagSeverity, Lang } from '../typesOps'
import { AttachButtons, EvidenceStrip } from './Evidence'
import { Sheet } from './Sheet'
import { Button } from './ui'
import type { FlagRequest } from './uiContext'
import { useGeoTag } from './useGeoTag'

const ICONS = { safety: ShieldAlert, spec: Ruler, defect: AlertTriangle, rework: Undo2 }
const LEVELS: { id: FlagSeverity; en: string; es: string }[] = [
  { id: 'low', en: 'Low', es: 'Bajo' },
  { id: 'medium', en: 'Medium', es: 'Medio' },
  { id: 'high', en: 'High', es: 'Alto' },
  { id: 'stop-work', en: 'Stop work', es: 'Parar obra' },
]

export function FlagSheet({ request, onClose }: { request: FlagRequest; onClose: () => void }) {
  const { state, dispatch, job } = useStore()
  const reporter = reporterOf(state)
  const spanish = state.previewRole === 'Day Worker' && state.workerLang === 'es'
  const lang: Lang = spanish ? 'es' : 'en'
  const t = (en: string, es: string) => (spanish ? es : en)
  const today = workdayToday()
  const mine = state.tasks.find((row) => row.crewId === reporterCrewId(state) && row.date === today && row.status !== 'done')
  const [kind, setKind] = useState<FlagReportKind | null>(null)
  const [text, setText] = useState('')
  const [picked, setPicked] = useState<FlagSeverity | null>(null)
  const [taskId, setTaskId] = useState(request.taskId ?? mine?.id ?? '')
  const [files, setFiles] = useState<string[]>([])
  const { geo, note } = useGeoTag()
  const [listening, setListening] = useState(false)
  const session = useRef<SpeechSession | null>(null)
  useEffect(() => () => session.current?.stop(), [])

  const task = state.tasks.find((row) => row.id === taskId)
  const jobId = task?.jobId ?? request.jobId ?? mine?.jobId ?? job?.id ?? ''
  const severity = picked ?? (kind ? autoSeverity(kind, text) : 'medium')
  const owner = flagOwner(state, severity, taskId, jobId)
  const canSend = kind !== null && (text.trim().length > 2 || files.length > 0)

  const talk = () => {
    if (listening) {
      session.current?.stop()
      return
    }
    setListening(true)
    session.current = adapters.speech.start(lang, {
      onInterim: () => undefined,
      onFinal: (chunk) => setText((prev) => `${prev} ${chunk}`.trim()),
      onError: (message) => toast(message, 'warn'),
      onEnd: () => setListening(false),
    })
  }

  const send = () => {
    if (!kind) return
    const label = FLAG_KINDS.find((row) => row.id === kind)
    const flag = buildFlag(state, { kind, severity, detail: text.trim() || `${label?.en}: see photo`, jobId, taskId, attachmentIds: files, voiceId: '', geo }, reporter)
    if (!dispatch({ type: 'raiseFlag', flag })) return
    for (const id of files) dispatch({ type: 'linkAttachment', id, links: { flagId: flag.id, jobId, taskId } })
    toast(t(`${flag.number} sent to ${flag.ownerName}. Thank you for speaking up.`, `${flag.number} enviado a ${flag.ownerName}. Gracias por avisar.`))
    onClose()
  }

  return (
    <Sheet
      title={t('Flag a problem', 'Reportar un problema')}
      subtitle={t('Anyone, any task. Quality is everyone’s job', 'Cualquiera, en cualquier tarea. La calidad es de todos')}
      onClose={onClose}
      footer={
        <Button tone="amber" className="tap w-full" disabled={!canSend} onClick={send} data-testid="flag-send">
          {kind ? t(`Send to ${owner.name}`, `Enviar a ${owner.name}`) : t('Pick what is wrong', 'Escoge qué pasa')}
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {FLAG_KINDS.map((row) => {
            const Icon = ICONS[row.id]
            return (
              <button key={row.id} type="button" aria-pressed={kind === row.id} onClick={() => setKind(row.id)} className={`flex min-h-24 flex-col items-start justify-between rounded-lg border-2 p-3 text-left ${kind === row.id ? 'border-navy bg-navy text-white' : 'border-line bg-white text-navy'}`} data-testid={`flag-${row.id}`}>
                <Icon size={24} />
                <span>
                  <span className="block text-[15px] font-bold leading-tight">{spanish ? row.es : row.en}</span>
                  <span className={`block text-[12px] ${kind === row.id ? 'text-[#c6d3df]' : 'text-muted'}`}>{spanish ? row.hintEs : row.hintEn}</span>
                </span>
              </button>
            )
          })}
        </div>

        <div>
          <label className="block">
            <span className="mb-1 block text-[13px] font-bold text-navy">{t('What do you see?', '¿Qué ves?')}</span>
            <textarea className="input min-h-20 text-[15px]" value={text} onChange={(event) => setText(event.target.value)} placeholder={t('Trench box pins are missing on the west end', 'Faltan los pasadores de la caja en el lado oeste')} data-testid="flag-text" />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {adapters.speech.isSupported() ? (
              <Button tone={listening ? 'navy' : 'ghost'} className="tap flex-1" onClick={talk}>
                <Mic size={20} /> {listening ? t('Stop', 'Parar') : t('Speak', 'Hablar')}
              </Button>
            ) : null}
            <div className="flex-[2]">
              <AttachButtons big geo={geo} links={{ jobId, taskId }} onAdded={(id) => setFiles((prev) => [...prev, id])} labels={[t('Photo', 'Foto'), t('File', 'Archivo')]} />
            </div>
          </div>
          <div className="mt-2 empty:hidden">
            <EvidenceStrip ids={files} />
          </div>
        </div>

        <div>
          <div className="mb-1 text-[13px] font-bold text-navy">{t('How serious?', '¿Qué tan grave?')}</div>
          <div className="grid grid-cols-4 gap-1.5">
            {LEVELS.map((row) => (
              <button key={row.id} type="button" aria-pressed={severity === row.id} onClick={() => setPicked(row.id)} className={`min-h-12 rounded-md border-2 px-1 text-[13px] font-bold ${severity === row.id ? (row.id === 'stop-work' || row.id === 'high' ? 'border-bad bg-bad text-white' : 'border-navy bg-navy text-white') : 'border-line bg-white'}`}>
                {spanish ? row.es : row.en}
              </button>
            ))}
          </div>
          <p className="mt-1.5 text-[13px] text-muted">
            {t(`Goes to ${owner.name}. Fix due in ${SLA_HOURS[severity]} hour${SLA_HOURS[severity] === 1 ? '' : 's'}.`, `Va a ${owner.name}. Se debe arreglar en ${SLA_HOURS[severity]} hora${SLA_HOURS[severity] === 1 ? '' : 's'}.`)}
            {picked === null && kind ? t(' Set from your words. Tap to change.', ' Según tus palabras. Toca para cambiar.') : ''}
          </p>
        </div>

        <label className="block">
          <span className="mb-1 block text-[13px] font-bold text-navy">{t('Where?', '¿Dónde?')}</span>
          <select className="input min-h-12 text-[15px]" value={taskId} onChange={(event) => setTaskId(event.target.value)}>
            <option value="">{t('Not tied to a task', 'Sin tarea')}</option>
            {state.tasks
              .filter((row) => row.status !== 'done' || row.id === taskId)
              .map((row) => (
                <option key={row.id} value={row.id}>
                  {spanish ? row.titleEs : row.title}
                </option>
              ))}
          </select>
        </label>
        <p className="text-[13px] text-muted" data-testid="geo-note">{spanish ? note.es : note.en}</p>
      </div>
    </Sheet>
  )
}
