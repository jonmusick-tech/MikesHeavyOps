import { useCallback, useEffect, useMemo, useState } from 'react'
import { ApiGate } from './components/ApiGate'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Layout } from './components/Layout'
import { Toasts } from './components/Toasts'
import { FlagSheet } from './components/FlagSheet'
import { UiContext, type FlagRequest, type UiValue, type VoiceRequest } from './components/uiContext'
import { VoiceCapture } from './components/VoiceCapture'
import { ROLE_HOME } from './lib/rbac'
import { Admin } from './modules/Admin'
import { BidSummary } from './modules/BidSummary'
import { ChangeOrders } from './modules/ChangeOrders'
import { Copilot } from './modules/Copilot'
import { CrewLoad } from './modules/CrewLoad'
import { CutStock } from './modules/CutStock'
import { DailyDiary } from './modules/DailyDiary'
import { DataTools } from './modules/DataTools'
import { EstimateEntry } from './modules/EstimateEntry'
import { Fleet } from './modules/Fleet'
import { Huddle } from './modules/Huddle'
import { JobCosting } from './modules/JobCosting'
import { MyDay } from './modules/MyDay'
import { Economics } from './modules/Economics'
import { HarnessStudio } from './modules/HarnessStudio'
import { MyMonth } from './modules/MyMonth'
import { MyWeek } from './modules/MyWeek'
import { Overview } from './modules/Overview'
import { Platform } from './modules/Platform'
import { Portfolio } from './modules/Portfolio'
import { QualityBoard } from './modules/QualityBoard'
import { Briefings } from './modules/Briefings'
import { ProductionHistory } from './modules/ProductionHistory'
import { RateBook } from './modules/RateBook'
import { ALL_ROUTE_IDS, canOpen } from './modules/registry'
import { ResourcePlanner } from './modules/ResourcePlanner'
import { RiskRadar } from './modules/RiskRadar'
import { Safety } from './modules/Safety'
import { TaktOptimizer } from './modules/TaktOptimizer'
import { Telemetry } from './modules/Telemetry'
import { TimeCard } from './modules/TimeCard'
import { VoiceLog } from './modules/VoiceLog'
import { WeatherOps } from './modules/WeatherOps'
import { gateway } from './services/adapters'
import { AppStoreProvider } from './store/AppStore'
import { usePlatform, useStore } from './store/context'
import { PlatformProvider } from './store/PlatformProvider'
import type { RouteId } from './types'

function readRoute(): RouteId | null {
  const hash = window.location.hash.replace(/^#\/?/, '').split('?')[0]
  return ALL_ROUTE_IDS.includes(hash as RouteId) ? (hash as RouteId) : null
}

function Screen({ route, go }: { route: RouteId; go: UiValue['go'] }) {
  switch (route) {
    case 'my-day':
      return <MyDay />
    case 'huddle':
      return <Huddle />
    case 'my-week':
      return <MyWeek />
    case 'my-month':
      return <MyMonth />
    case 'portfolio':
      return <Portfolio />
    case 'voice-log':
      return <VoiceLog />
    case 'risk':
      return <RiskRadar />
    case 'takt':
      return <TaktOptimizer />
    case 'cut-stock':
      return <CutStock />
    case 'weather':
      return <WeatherOps />
    case 'crew-load':
      return <CrewLoad />
    case 'telemetry':
      return <Telemetry />
    case 'quality':
      return <QualityBoard />
    case 'briefings':
      return <Briefings />
    case 'harness':
      return <HarnessStudio />
    case 'economics':
      return <Economics />
    case 'platform':
      return <Platform />
    case 'overview':
      return <Overview onRoute={go} />
    case 'bid-entry':
      return <EstimateEntry />
    case 'bid-summary':
      return <BidSummary onRoute={go} />
    case 'job-cost':
      return <JobCosting />
    case 'timecard':
      return <TimeCard />
    case 'production':
      return <ProductionHistory />
    case 'diary':
      return <DailyDiary />
    case 'changes':
      return <ChangeOrders />
    case 'dispatch':
      return <ResourcePlanner />
    case 'fleet':
      return <Fleet />
    case 'safety':
      return <Safety />
    case 'rate-book':
      return <RateBook />
    case 'data-tools':
      return <DataTools />
    case 'copilot':
      return <Copilot onJump={go} />
    case 'admin':
      return <Admin />
  }
}

function Shell() {
  const { state, dispatch, can } = useStore()
  const home = ROLE_HOME[state.previewRole]
  const [route, setRoute] = useState<RouteId | null>(readRoute)
  const [voice, setVoice] = useState<VoiceRequest | null>(null)
  const [flag, setFlag] = useState<FlagRequest | null>(null)

  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // A link to a screen this role cannot open falls back to the role's own home.
  const visible = route && canOpen(route, state.enabledModules, can) ? route : canOpen(home, state.enabledModules, can) ? home : 'my-day'

  useEffect(() => {
    if (readRoute() !== visible) window.history.replaceState(null, '', `#/${visible}`)
  }, [visible, route])

  const go = useCallback<UiValue['go']>(
    (next, extras) => {
      if (extras?.estimateId) dispatch({ type: 'selectEstimate', id: extras.estimateId })
      if (extras?.jobId) dispatch({ type: 'selectJob', id: extras.jobId })
      window.location.hash = `#/${next}`
      setRoute(next)
      window.scrollTo(0, 0)
    },
    [dispatch],
  )

  const ui = useMemo<UiValue>(() => ({ openVoice: (request) => setVoice(request ?? {}), openFlag: (request) => setFlag(request ?? {}), go }), [go])

  return (
    <UiContext.Provider value={ui}>
      <Layout route={visible} onRoute={go}>
        <ErrorBoundary scope={visible}>
          <Screen route={visible} go={go} />
        </ErrorBoundary>
      </Layout>
      {voice ? <VoiceCapture request={voice} onClose={() => setVoice(null)} /> : null}
      {flag ? <FlagSheet request={flag} onClose={() => setFlag(null)} /> : null}
      <Toasts />
    </UiContext.Provider>
  )
}

function TenantApp() {
  const { tenant } = usePlatform()
  return (
    <AppStoreProvider key={tenant.id} tenantId={tenant.id}>
      <Shell />
    </AppStoreProvider>
  )
}

export default function App() {
  return (
    <ErrorBoundary scope="app" full>
      {gateway ? (
        <ApiGate gateway={gateway}>
          {(remote, user) => (
            <AppStoreProvider key={user.id} tenantId={user.tenantId} remote={remote}>
              <Shell />
            </AppStoreProvider>
          )}
        </ApiGate>
      ) : (
        <PlatformProvider>
          <TenantApp />
        </PlatformProvider>
      )}
    </ErrorBoundary>
  )
}
