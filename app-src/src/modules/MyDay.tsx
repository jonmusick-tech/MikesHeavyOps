import { CheckCircle2, Flag, HardHat, MapPin, Mic, Pause, Phone, Play, Truck } from 'lucide-react'
import { useState } from 'react'
import { Meter, Notice } from '../components/bits'
import { ShiftCard } from '../components/ShiftCard'
import { Select } from '../components/ui'
import { useUi } from '../components/uiContext'
import { jobRollup } from '../lib/calc'
import { fromClock } from '../lib/cascade'
import { crewMembers, crewOf } from '../lib/crew'
import { isOpen } from '../lib/flags'
import { addWorkdays, clock, daysBetween, shortDate, stamp, todayIso, uid } from '../lib/format'
import { buildBriefing, tasksOn } from '../lib/harness'
import { lockState } from '../lib/opt/fleet'
import { summarizeDays } from '../lib/opt/weather'
import { toast } from '../lib/toast'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { CrewTask, Lang, TaskStatus } from '../typesOps'

const JSA: Record<string, { en: string; es: string }[]> = {
  trench: [
    { en: 'Box or bench in before anyone enters. Ladder within 25 feet', es: 'Caja o talud antes de entrar. Escalera a menos de 25 pies' },
    { en: 'Spoil pile 2 feet back from the edge', es: 'Material a 2 pies de la orilla' },
  ],
  concrete: [
    { en: 'Gloves and boots on. Wet concrete burns skin', es: 'Guantes y botas. El concreto fresco quema' },
    { en: 'Stay out of the pump hose swing', es: 'Fuera del alcance de la manguera' },
  ],
  asphalt: [
    { en: 'Long sleeves. Mix is near 300°F', es: 'Manga larga. La mezcla está a casi 300°F' },
    { en: 'Eye contact before you walk behind a roller', es: 'Contacto visual antes de pasar atrás del rodillo' },
  ],
  earthwork: [
    { en: 'Stay out of the swing radius', es: 'Fuera del radio de giro' },
    { en: 'Backing trucks: use a spotter', es: 'Camiones en reversa: usa señalero' },
  ],
  coating: [{ en: 'Respirator fitted before you spray', es: 'Respirador ajustado antes de rociar' }],
  none: [{ en: 'Eyes up around moving equipment', es: 'Atento a las máquinas en movimiento' }],
}

const STATUS: Record<TaskStatus, { en: string; es: string; cls: string }> = {
  ready: { en: 'Ready', es: 'Lista', cls: 'bg-well text-ink' },
  'in-progress': { en: 'Working', es: 'En proceso', cls: 'bg-[#d6ebfb] text-[#0f4c7d]' },
  paused: { en: 'Paused', es: 'En pausa', cls: 'bg-[#fff4d6] text-[#6b4100]' },
  blocked: { en: 'Blocked', es: 'Detenida', cls: 'bg-[#fdecea] text-bad' },
  delayed: { en: 'Running late', es: 'Atrasada', cls: 'bg-[#fff4d6] text-[#6b4100]' },
  done: { en: 'Done', es: 'Terminada', cls: 'bg-[#e8f6ee] text-good' },
}

export function MyDay() {
  const { state, dispatch, can } = useStore()
  const { openVoice, openFlag } = useUi()
  const { cascade, forecast, risks } = useOps()
  const [offset, setOffset] = useState<0 | 1>(0)
  const [hours, setHours] = useState<number | null>(null)
  const people = state.rateBook.employees.filter((row) => row.active && crewOf(state, row.id))
  const me = people.find((row) => row.id === state.actingEmployeeId) ?? people[0]
  const es = state.workerLang === 'es'
  const t = (en: string, sp: string) => (es ? sp : en)

  if (!me) {
    return <Notice tone="warn">No one is on a crew yet. Add people in the Rate Book, then put them on a crew.</Notice>
  }

  const anchor = cascade.anchor
  const date = addWorkdays(anchor, offset)
  const crew = crewOf(state, me.id)
  const tasks = crew ? tasksOn(state, cascade, crew.id, date) : []
  const job = state.jobs.find((row) => row.id === tasks[0]?.jobId) ?? state.jobs[0]
  const site = job?.site
  const day = summarizeDays(forecast).find((row) => row.date === date)
  const brief = buildBriefing(state, 'worker', { cascade, forecast, risks, employeeId: me.id, date }, offset ? 'evening' : 'gate')
  const units = state.equipment.filter((unit) => tasks.some((task) => task.equipmentIds.includes(unit.id)))
  const talk = [...new Set(tasks.map((task) => task.weather))].flatMap((kind) => JSA[kind]).slice(0, 4)
  const jsaKey = `${me.id}|${date}`
  const notice = state.notices.filter((row) => row.employeeId === me.id && row.date === date).pop()
  const first = tasks[0] ? cascade.byTask.get(tasks[0].id) : undefined
  const startHour = first ? fromClock(anchor, Math.max(first.start, offset * 10)).hour : 6
  const signed = state.timecards.some((card) => card.date === date && card.diary.startsWith('Worker sign-off') && card.lines.some((line) => line.employeeId === me.id))
  const doneCount = tasks.filter((task) => task.status === 'done').length
  const roll = job ? jobRollup(job, state) : null
  const defaultHours = Math.min(10, tasks.reduce((sum, task) => sum + Math.min(10, task.hours), 0)) || 8

  const setStatus = (task: CrewTask, status: TaskStatus) => {
    dispatch({ type: 'setTaskStatus', id: task.id, status, at: new Date().toISOString() })
  }

  const signTime = () => {
    if (!job || !job.costCodes.length) {
      toast(t('This job has no cost codes yet. Tell your site boss.', 'Esta obra no tiene códigos. Avisa a tu mayordomo.'), 'warn')
      return
    }
    const total = hours ?? defaultHours
    const klass = state.rateBook.laborClasses.find((row) => row.id === me.laborClassId)
    const list = tasks.length ? tasks : [null]
    const weight = list.reduce((sum, task) => sum + Math.min(10, task?.hours ?? 1), 0)
    const lines = list.map((task) => {
      const share = (total * Math.min(10, task?.hours ?? 1)) / weight
      const ot = total > 10 ? (share * (total - 10)) / total : 0
      const round = (value: number) => Math.round(value * 100) / 100
      return {
        id: uid('tl'), costCodeId: job.costCodes.find((code) => code.id === task?.costCodeId)?.id ?? job.costCodes[0].id, employeeId: me.id, laborClassId: klass?.id ?? '',
        regularHrs: round(share - ot), otHrs: round(ot), dtHrs: 0, equipmentId: '', equipHrs: 0, qtyInstalled: 0, laborRate: klass?.baseRate ?? 0, burdenPct: klass?.burdenPct ?? 0, equipRate: 0,
      }
    })
    const boss = state.rateBook.employees.find((row) => row.id === crew?.foremanId)?.name ?? ''
    dispatch({ type: 'saveTimecard', card: { id: uid('tc'), jobId: job.id, date, foreman: boss, weather: day ? `${Math.round(day.high)}F` : '', shift: 'Day', diary: `Worker sign-off: ${me.name}, ${new Date().toLocaleString('en-US')}`, crewSize: 1, laborRate: klass?.baseRate ?? 0, burdenPct: klass?.burdenPct ?? 0, equipRate: 0, lines } })
    toast(t(`${total} hours signed. Thank you.`, `${total} horas firmadas. Gracias.`))
  }

  return (
    <div className="mx-auto max-w-xl space-y-4" lang={state.workerLang}>
      <div className="flex items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="font-[family-name:var(--font-display)] text-[26px] font-bold leading-tight text-navy">
            {t('Hi', 'Hola')}, {me.name.split(' ')[0]}
          </h1>
          <p className="text-[15px] text-muted">
            {shortDate(date, es ? 'es-MX' : 'en-US')} · {crew ? (es ? crew.nameEs : crew.name) : ''}
          </p>
        </div>
        <div className="flex shrink-0 rounded-md border border-line bg-white p-0.5" role="group" aria-label="Language / Idioma">
          {(['en', 'es'] as Lang[]).map((lang) => (
            <button key={lang} type="button" aria-pressed={state.workerLang === lang} onClick={() => dispatch({ type: 'setWorkerLang', lang })} className={`min-h-11 min-w-12 rounded px-2 text-[15px] font-bold ${state.workerLang === lang ? 'bg-navy text-white' : 'text-navy'}`} data-testid={`lang-${lang}`}>
              {lang.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1 rounded-lg bg-well p-1" role="tablist">
        {([0, 1] as const).map((value) => (
          <button key={value} type="button" role="tab" aria-selected={offset === value} onClick={() => setOffset(value)} className={`min-h-12 rounded-md text-[16px] font-bold ${offset === value ? 'bg-white text-navy shadow-sm' : 'text-muted'}`} data-testid={value ? 'tab-tomorrow' : 'tab-today'}>
            {value ? t('Tomorrow', 'Mañana') : t('Today', 'Hoy')}
          </button>
        ))}
      </div>

      {offset === 0 && job ? <ShiftCard employeeId={me.id} jobId={job.id} es={es} onClockOut={(worked) => setHours(Math.round(worked * 4) / 4 || null)} /> : null}

      <section className="overflow-hidden rounded-lg bg-navy text-white" data-testid="shift-brief">
        <div className="flex items-baseline justify-between gap-3 px-4 pt-3">
          <div>
            <div className="text-[13px] text-[#a9bccd]">{t('Be there at', 'Llegar a las')}</div>
            <div className="tabular font-[family-name:var(--font-display)] text-4xl font-bold">{clock(startHour)}</div>
          </div>
          {day ? (
            <div className="text-right">
              <div className="tabular text-2xl font-bold">{Math.round(day.high)}°F</div>
              <div className="text-[13px] text-[#a9bccd]">
                {t('low', 'mín.')} {Math.round(day.low)}°, {day.rain >= 0.05 ? t('rain', 'lluvia') : t('dry', 'seco')}
              </div>
            </div>
          ) : null}
        </div>
        <ul className="mt-2 space-y-px bg-navy-3">
          {brief.lines
            .filter((row) => row.section === 'What changed for you' || row.section === 'Weather and safety')
            .map((row, i) => (
              <li key={i} className={`bg-navy px-4 py-2.5 text-[15px] ${row.tone === 'warn' || row.tone === 'bad' ? 'font-bold text-[#ffcf66]' : ''}`}>
                {es ? row.textEs : row.text}
              </li>
            ))}
        </ul>
        {notice ? <div className="bg-navy-3 px-4 py-2 text-[13px] text-[#c6d3df]">{t('Sheet prepared for you', 'Hoja preparada')} {stamp(notice.at)}</div> : null}
      </section>

      <section>
        <div className="mb-2 flex items-baseline justify-between">
          <h2 className="text-[18px] font-bold text-navy">{t('Your work', 'Tu trabajo')}</h2>
          <span className="tabular text-[14px] text-muted">
            {doneCount} / {tasks.length} {t('done', 'listas')}
          </span>
        </div>
        {tasks.length === 0 ? <Notice>{t('Nothing scheduled. Check with your site boss.', 'Nada programado. Pregunta a tu mayordomo.')}</Notice> : null}
        <ol className="space-y-3">
          {tasks.map((task) => {
            const row = cascade.byTask.get(task.id)
            const start = row ? fromClock(anchor, Math.max(row.start, offset * 10)) : null
            const moved = row && row.start > row.plannedStart + 0.4
            return (
              <li key={task.id} className={`rounded-lg border-2 bg-white p-3 ${task.status === 'in-progress' ? 'border-[#1f6fb2]' : 'border-line'}`} data-testid={`task-${task.id}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="tabular text-[15px] font-bold text-navy">
                    {start ? clock(start.hour) : ''}
                    {moved ? <span className="ml-2 font-normal text-muted line-through">{clock(task.startHour)}</span> : null}
                  </div>
                  <span className={`rounded px-2 py-0.5 text-[13px] font-bold ${STATUS[task.status].cls}`}>{es ? STATUS[task.status].es : STATUS[task.status].en}</span>
                </div>
                <h3 className="mt-0.5 text-[18px] font-bold leading-snug">{es ? task.titleEs : task.title}</h3>
                <p className="mt-0.5 text-[15px] text-muted">{es ? task.targetEs : task.target}</p>
                {offset === 0 && task.status !== 'done' ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {task.status === 'in-progress' ? (
                      <button type="button" className="tap flex items-center justify-center gap-2 bg-well text-navy" onClick={() => setStatus(task, 'paused')}>
                        <Pause size={20} /> {t('Pause', 'Pausa')}
                      </button>
                    ) : (
                      <button type="button" className="tap flex items-center justify-center gap-2 bg-navy text-white" onClick={() => setStatus(task, 'in-progress')}>
                        <Play size={20} /> {task.status === 'paused' ? t('Resume', 'Seguir') : t('Start', 'Empezar')}
                      </button>
                    )}
                    <button type="button" className="tap flex items-center justify-center gap-2 bg-good text-white" onClick={() => setStatus(task, 'done')}>
                      <CheckCircle2 size={20} /> {t('Done', 'Listo')}
                    </button>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ol>
      </section>

      <div className="grid grid-cols-[2fr_1fr] gap-2">
        <button type="button" onClick={() => openVoice({ taskId: tasks.find((task) => task.status === 'in-progress')?.id })} className="flex min-h-24 items-center justify-center gap-3 rounded-lg bg-amber text-[20px] font-bold text-[#1a1406]" data-testid="big-ptt">
          <Mic size={34} /> {t('Speak a note', 'Graba una nota')}
        </button>
        <button type="button" onClick={() => openFlag()} className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-lg border-2 border-bad bg-white text-[16px] font-bold text-bad" data-testid="worker-flag">
          <Flag size={26} /> {t('Flag it', 'Reportar')}
        </button>
      </div>

      {site ? (
        <section className="rounded-lg border border-line bg-white p-3">
          <h2 className="text-[18px] font-bold text-navy">{t('Getting there', 'Cómo llegar')}</h2>
          <dl className="mt-1 space-y-1.5 text-[15px]">
            <div>
              <dt className="sr-only">{t('Address', 'Dirección')}</dt>
              <dd className="font-semibold">{site.address}</dd>
            </div>
            <div>
              <dt className="inline text-muted">{t('Gate', 'Puerta')}: </dt>
              <dd className="inline">{es ? site.gateEs : site.gate}</dd>
            </div>
            <div>
              <dt className="inline text-muted">{t('Park', 'Estacionar')}: </dt>
              <dd className="inline">{es ? site.parkingEs : site.parking}</dd>
            </div>
          </dl>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a className="tap flex items-center justify-center gap-2 bg-well text-navy" href={`https://www.google.com/maps/search/?api=1&query=${site.lat},${site.lon}`} target="_blank" rel="noreferrer">
              <MapPin size={19} /> {t('Map', 'Mapa')}
            </a>
            <a className="tap flex items-center justify-center gap-2 bg-well text-navy" href={`tel:${site.superPhone}`}>
              <Phone size={19} /> {site.superName.split(' ')[0]}
            </a>
          </div>
        </section>
      ) : null}

      <section className="rounded-lg border border-line bg-white p-3">
        <h2 className="flex items-center gap-2 text-[18px] font-bold text-navy">
          <HardHat size={20} /> {t('Tailgate safety', 'Plática de seguridad')}
        </h2>
        <p className="mt-1 text-[15px]">{t('Hard hat, vest, boots, gloves, eye protection.', 'Casco, chaleco, botas, guantes y lentes.')}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px]">
          {talk.map((row) => (
            <li key={row.en}>{es ? row.es : row.en}</li>
          ))}
        </ul>
        {offset === 0 ? (
          state.jsaSigned[jsaKey] ? (
            <p className="mt-3 flex items-center gap-2 text-[15px] font-bold text-good">
              <CheckCircle2 size={20} /> {t('Signed', 'Firmado')} {stamp(state.jsaSigned[jsaKey])}
            </p>
          ) : (
            <button type="button" className="tap mt-3 w-full bg-navy text-white" onClick={() => dispatch({ type: 'signJsa', key: jsaKey, at: new Date().toISOString() })} data-testid="sign-jsa">
              {t('I heard it and I understand', 'Lo escuché y lo entiendo')}
            </button>
          )
        ) : null}
      </section>

      {units.length ? (
        <section className="rounded-lg border border-line bg-white p-3">
          <h2 className="flex items-center gap-2 text-[18px] font-bold text-navy">
            <Truck size={20} /> {t('Your gear', 'Tu equipo')}
          </h2>
          <ul className="mt-1 divide-y divide-line">
            {units.map((unit) => {
              const lock = lockState(unit, state.workOrders)
              return (
                <li key={unit.id} className="flex items-center justify-between gap-2 py-2 text-[15px]">
                  <span>
                    <b>{unit.code}</b> {unit.name}
                  </span>
                  {lock.state === 'locked' ? <span className="shrink-0 rounded bg-bad px-2 py-1 text-[13px] font-bold text-white">{t('Do not start', 'No prender')}</span> : <span className="shrink-0 text-[13px] text-good">{t('Clear to run', 'Lista para usar')}</span>}
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      {offset === 0 ? (
        <section className="rounded-lg border border-line bg-white p-3">
          <h2 className="text-[18px] font-bold text-navy">{t('My time', 'Mi tiempo')}</h2>
          {signed ? (
            <p className="mt-2 flex items-center gap-2 text-[15px] font-bold text-good">
              <CheckCircle2 size={20} /> {t('Time signed for today', 'Tiempo firmado por hoy')}
            </p>
          ) : (
            <>
              <div className="mt-2 flex items-center justify-between gap-3">
                <button type="button" className="tap w-16 bg-well text-2xl text-navy" onClick={() => setHours(Math.max(0.5, (hours ?? defaultHours) - 0.5))} aria-label={t('Half hour less', 'Media hora menos')}>
                  −
                </button>
                <div className="tabular text-center">
                  <div className="font-[family-name:var(--font-display)] text-4xl font-bold text-navy">{hours ?? defaultHours}</div>
                  <div className="text-[13px] text-muted">{t('hours', 'horas')}</div>
                </div>
                <button type="button" className="tap w-16 bg-well text-2xl text-navy" onClick={() => setHours(Math.min(16, (hours ?? defaultHours) + 0.5))} aria-label={t('Half hour more', 'Media hora más')}>
                  +
                </button>
              </div>
              <button type="button" className="tap mt-3 w-full bg-navy text-white" onClick={signTime} data-testid="sign-time">
                {t('Sign my time', 'Firmar mi tiempo')}
              </button>
            </>
          )}
        </section>
      ) : null}

      {job && (can('view.brief') || can('view.progress') || can('view.safetyTrends') || can('view.lookahead') || can('view.crews')) ? (
        <section className="rounded-lg border border-line bg-white p-3" data-testid="bigger-picture">
          <h2 className="text-[18px] font-bold text-navy">{t('The bigger picture', 'El panorama completo')}</h2>
          <div className="mt-2 space-y-3 text-[15px]">
            {can('view.brief') ? (
              <p>
                <b>{job.name.split('—')[0].trim()}</b> {t('for', 'para')} {job.owner}. {site ? t(`Finish by ${shortDate(site.endDate)}.`, `Terminar para ${shortDate(site.endDate, 'es-MX')}.`) : ''}
              </p>
            ) : null}
            {can('view.progress') && roll ? (
              <div>
                <div className="mb-1 flex justify-between">
                  <span>{t('Job complete', 'Avance de la obra')}</span>
                  <b className="tabular">{Math.round(roll.pctComplete * 100)}%</b>
                </div>
                <Meter value={roll.pctComplete} tone="good" height={12} />
              </div>
            ) : null}
            {can('view.safetyTrends') ? (
              <p>
                {t(`${daysBetween(state.incidentFreeSince, todayIso())} days without an incident. ${state.flags.filter((row) => !isOpen(row)).length} of ${state.flags.length} flags fixed because someone spoke up.`, `${daysBetween(state.incidentFreeSince, todayIso())} días sin incidentes. ${state.flags.filter((row) => !isOpen(row)).length} de ${state.flags.length} reportes arreglados porque alguien avisó.`)}
              </p>
            ) : null}
            {can('view.lookahead') && crew ? (
              <div>
                <div className="font-bold">{t('Coming up for your crew', 'Lo que sigue para tu cuadrilla')}</div>
                <ul className="mt-1 space-y-1">
                  {state.tasks
                    .filter((task) => task.crewId === crew.id && task.date > addWorkdays(anchor, 1) && task.date <= addWorkdays(anchor, 12))
                    .sort((a, b) => a.date.localeCompare(b.date))
                    .slice(0, 4)
                    .map((task) => (
                      <li key={task.id}>
                        <span className="tabular text-muted">{shortDate(task.date, es ? 'es-MX' : 'en-US')}</span> {es ? task.titleEs : task.title}
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}
            {can('view.crews') ? (
              <div>
                <div className="font-bold">{t('Other crews today', 'Otras cuadrillas hoy')}</div>
                <ul className="mt-1 space-y-1">
                  {state.crews
                    .filter((row) => row.id !== crew?.id)
                    .map((row) => ({ row, task: tasksOn(state, cascade, row.id, date)[0] }))
                    .filter((item) => item.task)
                    .map(({ row, task }) => (
                      <li key={row.id}>
                        <span className="text-muted">{es ? row.nameEs : row.name} ({crewMembers(state, row).length}):</span> {es ? task.titleEs : task.title}
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      <label className="block text-[13px] text-muted">
        {t('Demo: see the day of another crew member', 'Demo: ver el día de otra persona')}
        <Select className="mt-1 min-h-11" value={me.id} onChange={(event) => dispatch({ type: 'setActing', employeeId: event.target.value })} data-testid="acting">
          {people.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}, {row.role}
            </option>
          ))}
        </Select>
      </label>
    </div>
  )
}
