import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { ApiError } from '../api/http'
import { useAccount } from '../api/queries'
import type { Account } from '../api/types'
import { PeriodFilter } from '../components/PeriodFilter'
import { usePeriod } from '../lib/usePeriod'

/** What the layout hands to the tab pages. */
export interface AccountContext {
  account: Account
}

const TABS = [
  { to: '.', label: 'Overview', end: true },
  { to: 'trades', label: 'Trades', end: false },
  { to: 'breakdown', label: 'Breakdown', end: false },
] as const

/** The account's header, its tabs and the period filter; the chosen tab is drawn below. */
export function AccountLayout() {
  const params = useParams()
  const id = Number(params.id)
  const { search } = useLocation()
  const [period, setPeriod] = usePeriod()
  const account = useAccount(id)

  if (account.isError) {
    const missing = account.error instanceof ApiError && account.error.status === 404
    return (
      <>
        <p>
          <Link to="/">← Accounts</Link>
        </p>
        <p role="alert" className="error">
          {missing ? 'That account does not exist.' : `Could not load the account: ${account.error.message}`}
        </p>
      </>
    )
  }
  if (account.isPending) return <p className="muted">Loading…</p>

  const acct = account.data
  const hasTrades = acct.trade_count > 0

  return (
    <>
      <p>
        <Link to="/">← Accounts</Link>
      </p>
      <div className="page-head">
        <div>
          <h1>{acct.label}</h1>
          <p className="muted">
            {[acct.broker, acct.is_demo ? 'Demo' : 'Live', acct.currency].filter(Boolean).join(' · ')}
          </p>
        </div>
      </div>

      {hasTrades ? (
        <>
          {/* The period lives in the address, so the tabs carry it along. */}
          <nav className="tabs" aria-label="Account sections">
            {TABS.map((tab) => (
              <NavLink key={tab.label} to={{ pathname: tab.to, search }} end={tab.end} relative="route">
                {tab.label}
              </NavLink>
            ))}
          </nav>
          <PeriodFilter value={period} onChange={setPeriod} />
          <Outlet context={{ account: acct }} />
        </>
      ) : (
        <div className="card empty">
          <h2>No trades yet</h2>
          <p>
            Bring this account&apos;s history in with an MT5 report (<code>POST /import/mt5-report</code>)
            or the reporter EA, then come back here. The dashboard import page is the next piece of
            this project.
          </p>
        </div>
      )}
    </>
  )
}
