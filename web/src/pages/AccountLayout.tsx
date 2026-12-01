import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router-dom'
import { ApiError } from '../api/http'
import { useAccount, useReadOnly } from '../api/queries'
import type { Account } from '../api/types'

/** What the layout hands to the tab pages. */
export interface AccountContext {
  account: Account
}

const TABS = [
  { to: '.', label: 'Overview', end: true, changes: false },
  { to: 'trades', label: 'Trades', end: false, changes: false },
  { to: 'breakdown', label: 'Breakdown', end: false, changes: false },
  { to: 'import', label: 'Import', end: false, changes: true },
  { to: 'settings', label: 'Settings', end: false, changes: true },
] as const

/** The account's header and tabs; the chosen tab is drawn below. */
export function AccountLayout() {
  const params = useParams()
  const id = Number(params.id)
  const { search } = useLocation()
  const account = useAccount(id)
  const readOnly = useReadOnly()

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

      {/* The period lives in the address, so the tabs carry it along. */}
      <nav className="tabs" aria-label="Account sections">
        {TABS.filter((tab) => !(readOnly && tab.changes)).map((tab) => (
          <NavLink key={tab.label} to={{ pathname: tab.to, search }} end={tab.end} relative="route">
            {tab.label}
          </NavLink>
        ))}
      </nav>
      <Outlet context={{ account: acct } satisfies AccountContext} />
    </>
  )
}
