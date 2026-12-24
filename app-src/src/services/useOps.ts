import { useMemo } from 'react'
import { projectBoard, type CascadeResult } from '../lib/cascade'
import { buildRisks, type RiskItem } from '../lib/risk'
import { useStore } from '../store/context'
import { useForecast, type ForecastState } from './useForecast'

export interface OpsView extends ForecastState {
  cascade: CascadeResult
  risks: RiskItem[]
}

/** Live schedule projection, forecast, and risk register for the active company. */
export function useOps(): OpsView {
  const { state } = useStore()
  const weather = useForecast(state.company.lat, state.company.lon)
  const cascade = useMemo(() => projectBoard(state), [state])
  const risks = useMemo(() => buildRisks(state, cascade, weather.forecast), [state, cascade, weather.forecast])
  return { ...weather, cascade, risks }
}
