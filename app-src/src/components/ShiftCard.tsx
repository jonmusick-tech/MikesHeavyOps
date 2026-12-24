import { MapPin, MapPinOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { uid } from '../lib/format'
import { insideSite, openShift, readDevice, samplePoint } from '../lib/location'
import { toast } from '../lib/toast'
import { adapters } from '../services/adapters'
import { useStore } from '../store/context'
import type { GeoStamp, Shift } from '../typesOps'

const at = (iso: string, es: boolean) => new Date(iso).toLocaleTimeString(es ? 'es-MX' : 'en-US', { hour: 'numeric', minute: '2-digit' })

/** Clock-in, clock-out, and the plain-language promise about location. */
export function ShiftCard({ employeeId, jobId, es, onClockOut }: { employeeId: string; jobId: string; es: boolean; onClockOut?: (hours: number) => void }) {
  const { state, dispatch } = useStore()
  const [busy, setBusy] = useState(false)
  const t = (en: string, sp: string) => (es ? sp : en)
  const policy = state.locationPolicy
  const shift = openShift(state.shifts, employeeId)
  const last = state.shifts.filter((row) => row.employeeId === employeeId && row.clockOut).pop()
  const job = state.jobs.find((row) => row.id === (shift?.jobId ?? jobId))
  const fleetOnly = policy.mode === 'fleet-only'

  // Breadcrumbs exist only while this shift is open and the company chose that mode.
  const crumbs = shift && policy.mode === 'active-breadcrumbs' && shift.inGeo?.source !== 'sample' ? shift.id : ''
  const shiftRef = useRef(shift)
  useEffect(() => {
    shiftRef.current = shift
  }, [shift])
  useEffect(() => {
    if (!crumbs) return
    const id = window.setInterval(() => {
      void readDevice().then((point) => {
        if (!point || !shiftRef.current) return
        void adapters.shifts.breadcrumb(shiftRef.current, point).then((kept) => {
          if (kept) dispatch({ type: 'breadcrumb', id: crumbs, point })
        })
      })
    }, Math.max(1, policy.breadcrumbMinutes) * 60_000)
    return () => window.clearInterval(id)
  }, [crumbs, policy.breadcrumbMinutes, dispatch])

  const clockIn = async (sample: boolean) => {
    setBusy(true)
    const geo: GeoStamp | null = fleetOnly ? null : sample && job?.site ? samplePoint(job.site) : await readDevice()
    const now = new Date().toISOString()
    const next: Shift = { id: uid('sh'), employeeId, jobId, clockIn: now, clockOut: '', consentAt: fleetOnly ? '' : now, mode: policy.mode, inGeo: geo, outGeo: null, insideSite: insideSite(geo, job?.site, policy.geofenceRadiusM), breadcrumbs: [] }
    try {
      dispatch({ type: 'clockIn', shift: await adapters.shifts.clockIn(next) })
    } catch (error) {
      toast(error instanceof Error ? error.message : t('Could not clock in.', 'No se pudo marcar entrada.'), 'bad')
      setBusy(false)
      return
    }
    if (!geo && !fleetOnly) toast(t('Clocked in. Location was not available, so only the time was saved.', 'Entrada marcada. Sin ubicación, solo se guardó la hora.'), 'warn')
    setBusy(false)
  }

  const clockOut = async () => {
    if (!shift) return
    setBusy(true)
    const geo = fleetOnly ? null : shift.inGeo?.source === 'sample' && job?.site ? samplePoint(job.site) : await readDevice(4000)
    const done = await adapters.shifts.clockOut(shift, new Date().toISOString(), geo).catch((error: unknown) => {
      toast(error instanceof Error ? error.message : t('Could not clock out.', 'No se pudo marcar salida.'), 'bad')
      return null
    })
    setBusy(false)
    if (!done) return
    dispatch({ type: 'clockOut', id: shift.id, at: done.at, geo: done.geo })
    onClockOut?.((Date.parse(done.at) - Date.parse(shift.clockIn)) / 3_600_000)
  }

  const live = Boolean(shift) && !fleetOnly
  return (
    <section className={`rounded-lg border-2 bg-white p-3 ${live ? 'border-good' : 'border-line'}`} data-testid="shift-card">
      <div className="flex items-start gap-2">
        {live ? <MapPin size={22} className="mt-0.5 shrink-0 text-good" /> : <MapPinOff size={22} className="mt-0.5 shrink-0 text-muted" />}
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-bold text-navy" data-testid="location-status">
            {fleetOnly
              ? t('Your location is never recorded', 'Tu ubicación nunca se registra')
              : shift
                ? t('Location active only while clocked in', 'Ubicación activa solo mientras estás en turno')
                : t('Location is off', 'Ubicación apagada')}
          </div>
          <p className="text-[14px] text-muted">
            {shift ? (
              <>
                {t('In at', 'Entrada')} {at(shift.clockIn, es)}
                {shift.insideSite === null ? '' : shift.insideSite ? t(', inside the jobsite', ', dentro de la obra') : t(', outside the jobsite boundary', ', fuera del límite de la obra')}.{' '}
              </>
            ) : last ? (
              <>
                {t('Last shift', 'Último turno')}: {at(last.clockIn, es)} {t('to', 'a')} {at(last.clockOut, es)}.{' '}
              </>
            ) : null}
            {fleetOnly
              ? t('Your company tracks machines, not people.', 'La empresa rastrea máquinas, no personas.')
              : policy.mode === 'geofence-ping'
                ? t('One reading when you clock in and one when you clock out. Nothing in between, nothing after.', 'Una lectura al entrar y otra al salir. Nada en medio, nada después.')
                : t(`A reading every ${policy.breadcrumbMinutes} minutes while clocked in. It stops when you clock out.`, `Una lectura cada ${policy.breadcrumbMinutes} minutos en turno. Se detiene al salir.`)}
          </p>
        </div>
      </div>
      <button type="button" disabled={busy} onClick={() => void (shift ? clockOut() : clockIn(false))} className={`tap mt-3 w-full ${shift ? 'bg-navy text-white' : 'bg-good text-white'}`} data-testid={shift ? 'clock-out' : 'clock-in'}>
        {busy ? t('One moment…', 'Un momento…') : shift ? t('Clock out', 'Marcar salida') : t('Clock in', 'Marcar entrada')}
      </button>
      {!shift && !fleetOnly && job?.site ? (
        <button type="button" disabled={busy} onClick={() => void clockIn(true)} className="mt-2 w-full py-2 text-[13px] text-muted underline" data-testid="clock-in-sample">
          {t('Trying the demo? Clock in with a sample jobsite location', '¿Es una prueba? Marcar entrada con ubicación de ejemplo')}
        </button>
      ) : null}
    </section>
  )
}
