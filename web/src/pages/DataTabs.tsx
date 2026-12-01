import { Link, Outlet, useOutletContext } from 'react-router-dom'
import { PeriodFilter } from '../components/PeriodFilter'
import { usePeriod } from '../lib/usePeriod'
import type { AccountContext } from './AccountLayout'

/** Wraps the tabs that show figures: the period filter, or a pointer to Import when empty. */
export function DataTabs() {
  const context = useOutletContext<AccountContext>()
  const [period, setPeriod] = usePeriod()
  const { account } = context

  if (account.trade_count === 0) {
    return (
      <div className="card empty">
        <h2>No trades yet</h2>
        <p>
          Bring this account&apos;s history in with an MT5 report on the{' '}
          <Link to={`/accounts/${account.id}/import`}>Import tab</Link>, or send trades live with the
          reporter EA (create its API key on the{' '}
          <Link to={`/accounts/${account.id}/settings`}>Settings tab</Link>).
        </p>
      </div>
    )
  }

  return (
    <>
      <PeriodFilter value={period} onChange={setPeriod} />
      <Outlet context={context} />
    </>
  )
}
