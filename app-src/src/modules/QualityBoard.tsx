import { Check, FileText, Flag, Hammer, MapPin } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Stat, StatBand } from '../components/bits'
import { EvidenceStrip } from '../components/Evidence'
import { Button, EmptyState, PageHeader, StatusPill } from '../components/ui'
import { useUi } from '../components/uiContext'
import { FLAG_KINDS, FLAG_STEPS, hoursLeft, isOpen, reporterOf, slaLabel } from '../lib/flags'
import { addWorkdays, stamp, uid, workdayToday } from '../lib/format'
import { geoLabel } from '../lib/location'
import { toast } from '../lib/toast'
import { newTask } from '../lib/voice/apply'
import { useStore } from '../store/context'
import type { FlagStatus, QualityFlag } from '../typesOps'

const NEXT: Partial<Record<FlagStatus, { status: FlagStatus; en: string }>> = {
  new: { status: 'acknowledged', en: 'I see it' },
  acknowledged: { status: 'in-progress', en: 'Working on it' },
  'in-progress': { status: 'fixed', en: 'It is fixed' },
  fixed: { status: 'verified', en: 'Checked, close it' },
}

export function QualityBoard() {
  const { state, dispatch, can } = useStore()
  const { openFlag, go } = useUi()
  const [filter, setFilter] = useState<'open' | 'mine' | 'all'>('open')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const me = reporterOf(state)
  const spanish = state.previewRole === 'Day Worker' && state.workerLang === 'es'
  const t = (en: string, es: string) => (spanish ? es : en)
  const triage = can('do.triage')
  // Anyone can always follow what they raised. The rest of the board needs the transparency setting.
  const visible = state.flags.filter((row) => triage || can('view.safetyTrends') || row.reportedBy === me.name)
  const rows = visible.filter((row) => (filter === 'open' ? isOpen(row) || row.status === 'fixed' : filter === 'mine' ? row.reportedBy === me.name || row.ownerName === me.name : true)).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || a.dueAt.localeCompare(b.dueAt))
  const open = visible.filter(isOpen)
  const late = open.filter((row) => hoursLeft(row, now) < 0)
  const closed = visible.filter((row) => !isOpen(row))
  const onTime = closed.filter((row) => (row.history.find((step) => step.status === 'fixed' || step.status === 'verified')?.at ?? '') <= row.dueAt)

  const move = (flag: QualityFlag, status: FlagStatus) => dispatch({ type: 'moveFlag', id: flag.id, status, by: me.name, note: '', at: new Date().toISOString() })

  const toTask = (flag: QualityFlag) => {
    const source = state.tasks.find((row) => row.id === flag.taskId)
    const task = newTask({
      jobId: flag.jobId, title: `Fix: ${flag.title}`, crewId: source?.crewId ?? state.crews[0]?.id ?? '', date: workdayToday(), hours: 2, zone: source?.zone ?? 'Main', costCodeId: source?.costCodeId ?? '', startHour: 14, target: `${flag.number}. Fix it, take a photo, and close the flag`, targetEs: `${flag.number}. Arréglalo, toma foto y cierra el reporte`, critical: flag.severity === 'stop-work' || flag.severity === 'high',
    })
    if (task.date === flag.dueAt.slice(0, 10) || flag.severity !== 'low') task.date = workdayToday()
    else task.date = addWorkdays(workdayToday(), 1)
    if (!dispatch({ type: 'saveTask', task })) return
    dispatch({ type: 'linkFlag', id: flag.id, patch: { taskRef: task.id } })
    if (flag.status === 'new' || flag.status === 'acknowledged') move(flag, 'in-progress')
    toast(`Corrective task added to the ${state.crews.find((row) => row.id === task.crewId)?.name ?? 'crew'} board.`)
  }

  const toChange = (flag: QualityFlag) => {
    const id = uid('pco')
    const number = `PCO-${String(state.changeOrders.filter((row) => row.jobId === flag.jobId).length + 20).padStart(3, '0')}`
    const job = state.jobs.find((row) => row.id === flag.jobId)
    const costCodeId = state.tasks.find((row) => row.id === flag.taskId)?.costCodeId || job?.costCodes[0]?.id || ''
    if (!dispatch({ type: 'addChangeOrder', order: { id, jobId: flag.jobId, number, title: flag.title, costCodeId, amount: 0, status: 'Draft', tm: true, voiceId: flag.voiceId || undefined, notes: `From ${flag.number}, raised by ${flag.reportedBy} ${flag.at}. ${flag.detail} Price it before you submit.` } })) return
    dispatch({ type: 'linkFlag', id: flag.id, patch: { changeOrderRef: id } })
    toast(`${number} drafted with no price yet. Add the cost in Change Orders.`)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Quality is everyone’s job', 'La calidad es de todos')}
        subtitle={t('Anyone can flag anything. Every flag gets an owner and a clock', 'Cualquiera puede reportar. Cada reporte tiene responsable y tiempo límite')}
        actions={
          <Button tone="amber" className="min-h-11" onClick={() => openFlag()} data-testid="raise-flag">
            <Flag size={16} /> {t('Flag a problem', 'Reportar un problema')}
          </Button>
        }
      />
      <StatBand>
        <Stat label={t('Open', 'Abiertos')} value={String(open.length)} tone={open.length ? 'warn' : 'good'} />
        <Stat label={t('Past due', 'Vencidos')} value={String(late.length)} tone={late.length ? 'bad' : 'good'} />
        <Stat label={t('Fixed on time', 'A tiempo')} value={closed.length ? `${Math.round((onTime.length / closed.length) * 100)}%` : '–'} tone="good" />
        <Stat label={t('People speaking up', 'Personas que avisan')} value={String(new Set(visible.map((row) => row.reportedBy)).size)} />
      </StatBand>
      <div className="flex gap-2">
        {(
          [
            ['open', t('Open', 'Abiertos')],
            ['mine', t('Mine', 'Míos')],
            ['all', t('All', 'Todos')],
          ] as const
        ).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`min-h-11 rounded-md border-2 px-4 text-sm font-bold ${filter === id ? 'border-navy bg-navy text-white' : 'border-line bg-white'}`}>
            {label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? <EmptyState title={t('Nothing here', 'Nada aquí')} detail={t('When someone flags a problem it shows up with an owner and a due time.', 'Cuando alguien reporte algo, aparecerá aquí.')} /> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {rows.map((flag) => {
          const left = hoursLeft(flag, now)
          const step = FLAG_STEPS.findIndex((row) => row.id === flag.status)
          const next = NEXT[flag.status]
          const task = state.tasks.find((row) => row.id === flag.taskId)
          return (
            <article key={flag.id} className={`rounded-md border-2 bg-white p-3 ${isOpen(flag) && left < 0 ? 'border-bad' : flag.severity === 'stop-work' && isOpen(flag) ? 'border-bad' : 'border-line'}`} data-testid={`flag-${flag.number}`}>
              <div className="flex flex-wrap items-center gap-2 text-[13px]">
                <b className="text-navy">{flag.number}</b>
                <StatusPill label={flag.severity.replace('-', ' ')} tone={flag.severity === 'stop-work' || flag.severity === 'high' ? 'bad' : flag.severity === 'medium' ? 'warn' : 'muted'} />
                <span className="text-muted">{FLAG_KINDS.find((row) => row.id === flag.kind)?.[spanish ? 'es' : 'en']}</span>
                <span className={`tabular ml-auto font-bold ${!isOpen(flag) ? 'text-good' : left < 0 ? 'text-bad' : left < 2 ? 'text-warn' : 'text-ink'}`}>{slaLabel(flag, now)}</span>
              </div>
              <h2 className="mt-1.5 text-[16px] font-bold leading-snug">{flag.title}</h2>
              {flag.detail !== flag.title ? <p className="mt-0.5 text-sm text-muted">{flag.detail}</p> : null}
              <p className="mt-1 text-[13px] text-muted">
                {flag.reportedBy} · {stamp(flag.at)}
                {task ? ` · ${spanish ? task.titleEs : task.title}` : ''}
              </p>
              {flag.geo ? (
                <p className="tabular mt-0.5 flex items-center gap-1 text-[12px] text-muted">
                  <MapPin size={12} /> {geoLabel(flag.geo)}
                </p>
              ) : null}
              <div className="mt-2 empty:hidden">
                <EvidenceStrip ids={flag.attachmentIds} />
              </div>
              <ol className="mt-3 grid grid-cols-5 gap-1" aria-label="Status">
                {FLAG_STEPS.map((row, i) => (
                  <li key={row.id} className="text-[11px]">
                    <div className={`mb-1 h-2 rounded-sm ${i <= step ? 'bg-good' : 'bg-well'}`} />
                    <span className={i === step ? 'font-bold text-navy' : 'text-muted'}>{spanish ? row.es : row.en}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-2 text-[13px]">
                {t('Owner', 'Responsable')}: <b>{flag.ownerName}</b>
              </p>
              {triage ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {next ? (
                    <Button tone="navy" className="min-h-11" onClick={() => move(flag, next.status)}>
                      <Check size={14} /> {next.en}
                    </Button>
                  ) : null}
                  {isOpen(flag) && !flag.taskRef && can('do.schedule') ? (
                    <Button className="min-h-11" onClick={() => toTask(flag)}>
                      <Hammer size={14} /> Make it a task
                    </Button>
                  ) : null}
                  {!flag.changeOrderRef && can('do.approveCO') && flag.kind !== 'safety' ? (
                    <Button className="min-h-11" onClick={() => toChange(flag)}>
                      <FileText size={14} /> Bill it
                    </Button>
                  ) : null}
                  {flag.taskRef ? (
                    <Button className="min-h-11" onClick={() => go('huddle')}>
                      On the board
                    </Button>
                  ) : null}
                  {flag.changeOrderRef ? <StatusPill label={state.changeOrders.find((row) => row.id === flag.changeOrderRef)?.number ?? 'Change order'} tone="navy" /> : null}
                </div>
              ) : null}
            </article>
          )
        })}
      </div>
    </div>
  )
}
