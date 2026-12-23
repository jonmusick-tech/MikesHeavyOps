import { useEffect, useState } from 'react'
import { Layout } from './components/Layout'
import { ALL_ROUTE_IDS, isRouteEnabled } from './modules/registry'
import { Admin } from './modules/Admin'
import { BidSummary } from './modules/BidSummary'
import { ChangeOrders } from './modules/ChangeOrders'
import { Copilot } from './modules/Copilot'
import { DailyDiary } from './modules/DailyDiary'
import { DataTools } from './modules/DataTools'
import { EstimateEntry } from './modules/EstimateEntry'
import { Fleet } from './modules/Fleet'
import { JobCosting } from './modules/JobCosting'
import { Overview } from './modules/Overview'
import { ProductionHistory } from './modules/ProductionHistory'
import { RateBook } from './modules/RateBook'
import { ResourcePlanner } from './modules/ResourcePlanner'
import { Safety } from './modules/Safety'
import { TimeCard } from './modules/TimeCard'
import { AppStoreProvider } from './store/AppStore'
import { useStore } from './store/context'
import type { RouteId } from './types'

function readRoute(): RouteId {
  const hash = window.location.hash.replace('#/', '').replace('#', '')
  return ALL_ROUTE_IDS.includes(hash as RouteId) ? (hash as RouteId) : 'overview'
}

function Shell() {
  const { state, dispatch } = useStore()
  const [route, setRoute] = useState<RouteId>(readRoute)

  useEffect(() => {
    const onHash = () => setRoute(readRoute())
    window.addEventListener('hashchange', onHash)
    if (!window.location.hash) window.location.hash = '#/overview'
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  const go = (next: RouteId) => {
    window.location.hash = `#/${next}`
    setRoute(next)
  }

  const jump = (next: RouteId, extras?: { estimateId?: string; jobId?: string }) => {
    if (extras?.estimateId) dispatch({ type: 'selectEstimate', id: extras.estimateId })
    if (extras?.jobId) dispatch({ type: 'selectJob', id: extras.jobId })
    go(next)
  }

  const visibleRoute = isRouteEnabled(route, state.enabledModules) ? route : 'overview'

  return (
    <Layout route={visibleRoute} onRoute={go} onJump={jump}>
      {visibleRoute === 'overview' ? <Overview onRoute={go} /> : null}
      {visibleRoute === 'bid-entry' ? <EstimateEntry /> : null}
      {visibleRoute === 'bid-summary' ? <BidSummary onRoute={go} /> : null}
      {visibleRoute === 'job-cost' ? <JobCosting /> : null}
      {visibleRoute === 'timecard' ? <TimeCard /> : null}
      {visibleRoute === 'production' ? <ProductionHistory /> : null}
      {visibleRoute === 'diary' ? <DailyDiary /> : null}
      {visibleRoute === 'changes' ? <ChangeOrders /> : null}
      {visibleRoute === 'dispatch' ? <ResourcePlanner /> : null}
      {visibleRoute === 'fleet' ? <Fleet /> : null}
      {visibleRoute === 'safety' ? <Safety /> : null}
      {visibleRoute === 'rate-book' ? <RateBook /> : null}
      {visibleRoute === 'data-tools' ? <DataTools /> : null}
      {visibleRoute === 'copilot' ? <Copilot onJump={jump} /> : null}
      {visibleRoute === 'admin' ? <Admin /> : null}
    </Layout>
  )
}

export default function App() {
  return (
    <AppStoreProvider>
      <Shell />
    </AppStoreProvider>
  )
}
