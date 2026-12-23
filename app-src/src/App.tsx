import { useEffect, useState } from 'react'
import { Layout } from './components/Layout'
import { BidSummary } from './modules/BidSummary'
import { ChangeOrders } from './modules/ChangeOrders'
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
import type { RouteId } from './types'

const ROUTES: RouteId[] = [
  'overview',
  'bid-entry',
  'bid-summary',
  'job-cost',
  'timecard',
  'production',
  'diary',
  'changes',
  'dispatch',
  'fleet',
  'safety',
  'rate-book',
  'data-tools',
]

function readRoute(): RouteId {
  const hash = window.location.hash.replace('#/', '').replace('#', '')
  return ROUTES.includes(hash as RouteId) ? (hash as RouteId) : 'overview'
}

function Shell() {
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

  return (
    <Layout route={route} onRoute={go}>
      {route === 'overview' ? <Overview onRoute={go} /> : null}
      {route === 'bid-entry' ? <EstimateEntry /> : null}
      {route === 'bid-summary' ? <BidSummary onRoute={go} /> : null}
      {route === 'job-cost' ? <JobCosting /> : null}
      {route === 'timecard' ? <TimeCard /> : null}
      {route === 'production' ? <ProductionHistory /> : null}
      {route === 'diary' ? <DailyDiary /> : null}
      {route === 'changes' ? <ChangeOrders /> : null}
      {route === 'dispatch' ? <ResourcePlanner /> : null}
      {route === 'fleet' ? <Fleet /> : null}
      {route === 'safety' ? <Safety /> : null}
      {route === 'rate-book' ? <RateBook /> : null}
      {route === 'data-tools' ? <DataTools /> : null}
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
