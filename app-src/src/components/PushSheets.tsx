import { MessageSquare, Send } from 'lucide-react'
import { useState } from 'react'
import { crewMembers } from '../lib/crew'
import { addWorkdays, shortDate, uid, workdayToday } from '../lib/format'
import { buildBriefing } from '../lib/harness'
import { toast } from '../lib/toast'
import { adapters } from '../services/adapters'
import { useOps } from '../services/useOps'
import { useStore } from '../store/context'
import type { CrewNotice } from '../typesOps'
import { Sheet } from './Sheet'
import { Button } from './ui'

/** Writes tomorrow's sheet for every person, in their language, and hands it to the sender's own messaging app. */
export function PushSheets({ crewIds }: { crewIds: string[] }) {
  const { state, dispatch } = useStore()
  const { cascade, forecast, risks } = useOps()
  const [open, setOpen] = useState(false)
  const date = addWorkdays(workdayToday(), 1)
  const people = state.crews.filter((row) => crewIds.includes(row.id)).flatMap((row) => crewMembers(state, row))
  const latest = (id: string) => state.notices.filter((row) => row.employeeId === id && row.date === date).pop()

  const prepare = async () => {
    const notices: CrewNotice[] = people.map((person) => {
      const lang = person.lang ?? 'en'
      const brief = buildBriefing(state, 'worker', { cascade, forecast, risks, employeeId: person.id, date }, 'evening')
      const task = brief.lines.find((row) => row.section === 'Your work')
      const site = state.jobs.find((job) => state.tasks.some((row) => row.date === date && row.jobId === job.id && state.crews.some((crew) => crew.id === row.crewId && (crew.foremanId === person.id || crew.memberIds.includes(person.id)))))?.site
      const lines = brief.lines.filter((row) => row !== task && (row.section === 'What changed for you' || row.section === 'Weather and safety')).map((row) => (lang === 'es' ? row.textEs : row.text))
      const body = [`${state.company.name}, ${shortDate(date, lang === 'es' ? 'es-MX' : 'en-US')}`, task ? (lang === 'es' ? task.textEs : task.text) : lang === 'es' ? 'Pregunta a tu mayordomo.' : 'Check with your site boss.', site ? `${site.address}. ${lang === 'es' ? site.gateEs : site.gate}.` : '', ...lines].filter(Boolean).join('\n')
      return { id: uid('nt'), at: new Date().toISOString(), date, employeeId: person.id, lang, channel: 'preview', body }
    })
    const sent = await adapters.notify.send(notices)
    if (dispatch({ type: 'addNotices', notices: sent })) toast(`${sent.length} sheets ready for ${shortDate(date)}.`)
  }

  return (
    <>
      <Button tone="amber" className="min-h-11" onClick={() => setOpen(true)} data-testid="push-sheets">
        <Send size={15} /> Tomorrow’s sheets
      </Button>
      {open ? (
        <Sheet
          title={`Sheets for ${shortDate(date)}`}
          subtitle="Written in each person’s language"
          onClose={() => setOpen(false)}
          footer={
            <Button tone="amber" className="tap w-full" onClick={() => void prepare()} data-testid="prepare-sheets">
              {people.some((row) => latest(row.id)) ? 'Rewrite all from the current plan' : `Prepare ${people.length} sheets`}
            </Button>
          }
        >
          <p className="mb-3 text-[13px] text-muted">Texting opens your own messaging app with the sheet filled in. Sending to everyone automatically needs an SMS provider on the backend.</p>
          <div className="space-y-2">
            {people.map((person) => {
              const notice = latest(person.id)
              const link = notice ? adapters.notify.deepLink(notice, person.phone) : null
              return (
                <div key={person.id} className="rounded-md border border-line bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-sm font-bold">
                      {person.name} <span className="font-normal text-muted">{person.lang === 'es' ? 'Español' : 'English'}</span>
                    </div>
                    {link ? (
                      <a className="btn btn-navy min-h-10" href={link}>
                        <MessageSquare size={14} /> Text it
                      </a>
                    ) : null}
                  </div>
                  {notice ? <pre className="mt-2 whitespace-pre-wrap rounded bg-well p-2 font-sans text-[13px]">{notice.body}</pre> : <p className="mt-1 text-[13px] text-muted">Not prepared yet.</p>}
                </div>
              )
            })}
          </div>
        </Sheet>
      ) : null}
    </>
  )
}
