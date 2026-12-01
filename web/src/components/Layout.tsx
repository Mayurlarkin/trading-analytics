import { Link, NavLink, Outlet } from 'react-router-dom'
import { useMe, useReadOnly } from '../api/queries'
import { useAuth } from '../auth/useAuth'
import { SystemStatus } from './SystemStatus'

export function Layout() {
  const { logout } = useAuth()
  const me = useMe()
  const readOnly = useReadOnly()

  return (
    <div className="shell">
      <header className="topbar">
        <Link to="/" className="brand">
          Trading Analytics
        </Link>
        <nav aria-label="Main">
          <NavLink to="/" end>
            Accounts
          </NavLink>
        </nav>
        <div className="topbar-user">
          {me.data && <span className="muted">{me.data.email}</span>}
          <button type="button" className="button secondary" onClick={logout}>
            Log out
          </button>
        </div>
      </header>
      {readOnly && (
        <p className="banner" role="status">
          You are looking at a read-only demo with invented sample data. Nothing here is real
          trading, and nothing can be changed.
        </p>
      )}
      <main className="page">
        <Outlet />
      </main>
      <footer className="footer">
        <SystemStatus />
        <p className="muted small">Not financial advice. Past results do not predict future ones.</p>
      </footer>
    </div>
  )
}
