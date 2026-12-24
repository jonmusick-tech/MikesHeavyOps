import { useEffect, useState } from 'react'
import { geoRule, readDevice, samplePoint } from '../lib/location'
import { reporterOf } from '../lib/flags'
import { useStore } from '../store/context'
import type { GeoStamp } from '../typesOps'

/** Takes one reading when a capture opens, if the reporter is on the clock and policy allows it. */
export function useGeoTag(): { geo: GeoStamp | null; note: { en: string; es: string } } {
  const { state } = useStore()
  const rule = geoRule(state, reporterOf(state).id)
  const [geo, setGeo] = useState<GeoStamp | null>(null)
  const [tried, setTried] = useState(false)
  const shift = rule.ok ? rule.shift : null
  const site = state.jobs.find((row) => row.id === shift?.jobId)?.site
  const sampleLat = shift?.inGeo?.source === 'sample' ? site?.lat : undefined
  const sampleLon = shift?.inGeo?.source === 'sample' ? site?.lon : undefined

  useEffect(() => {
    if (!shift?.id) return
    let live = true
    const done = (point: GeoStamp | null) => {
      if (!live) return
      setGeo(point)
      setTried(true)
    }
    if (sampleLat !== undefined && sampleLon !== undefined) void Promise.resolve(samplePoint({ lat: sampleLat, lon: sampleLon })).then(done)
    else void readDevice().then(done)
    return () => {
      live = false
    }
  }, [shift?.id, sampleLat, sampleLon])

  if (!rule.ok) {
    return {
      geo: null,
      note: rule.reason === 'fleet-only' ? { en: 'Location is off for people at this company.', es: 'La ubicación de personas está apagada en esta empresa.' } : { en: 'No location: you are not clocked in.', es: 'Sin ubicación: no has marcado entrada.' },
    }
  }
  if (geo) return { geo, note: { en: 'Location and time will be saved with this.', es: 'Se guardará con hora y ubicación.' } }
  return { geo: null, note: tried ? { en: 'Location not available. Time is still saved.', es: 'Ubicación no disponible. La hora sí se guarda.' } : { en: 'Finding location…', es: 'Buscando ubicación…' } }
}
