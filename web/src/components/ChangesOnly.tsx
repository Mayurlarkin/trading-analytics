import { Link, Outlet, useOutletContext } from 'react-router-dom'
import { useReadOnly } from '../api/queries'

/** Pages inside this route change things, so the read-only demo gets a polite refusal instead. */
export function ChangesOnly() {
  const readOnly = useReadOnly()
  const context = useOutletContext() // handed on to the page below
  if (!readOnly) return <Outlet context={context} />
  return (
    <div className="card empty">
      <h2>Not available in the demo</h2>
      <p>
        The demo is read-only, so importing trades and changing settings are switched off. Go back
        to the <Link to="/">accounts</Link> to keep exploring.
      </p>
    </div>
  )
}
