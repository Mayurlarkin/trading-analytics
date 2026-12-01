import { useState, type FormEvent } from 'react'
import { useUpdateAccount } from '../api/queries'
import type { Account } from '../api/types'
import { changesFor } from '../lib/accountChanges'
import { SERVER_TIME_SUGGESTIONS } from '../lib/serverTime'

export function AccountSettingsForm({ account }: { account: Account }) {
  const update = useUpdateAccount(account.id)
  const [label, setLabel] = useState(account.label)
  const [broker, setBroker] = useState(account.broker ?? '')
  const [currency, setCurrency] = useState(account.currency)
  const [balance, setBalance] = useState(String(account.starting_balance))
  const [serverTime, setServerTime] = useState(account.server_timezone ?? '')
  const [isDemo, setIsDemo] = useState(account.is_demo)

  const changes = changesFor(account, { label, broker, currency, balance, serverTime, isDemo })
  const changed = Object.keys(changes).length > 0
  const changesFigures = 'starting_balance' in changes || 'currency' in changes

  function submit(event: FormEvent) {
    event.preventDefault()
    if (changed) update.mutate(changes)
  }

  return (
    <form onSubmit={submit} className="card form" aria-label="Account settings">
      <h2>Account settings</h2>
      <label>
        Name
        <input required maxLength={100} value={label} onChange={(e) => setLabel(e.target.value)} />
      </label>
      <label>
        Broker (optional)
        <input maxLength={100} value={broker} onChange={(e) => setBroker(e.target.value)} />
      </label>
      <div className="row">
        <label>
          Currency
          <input
            required
            pattern="[A-Za-z]{3}"
            title="A 3-letter currency code, e.g. USD"
            maxLength={3}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          />
        </label>
        <label>
          Starting balance
          <input
            required
            inputMode="decimal"
            pattern="[0-9]+(\.[0-9]{1,2})?"
            title="A number with up to 2 decimals"
            value={balance}
            onChange={(e) => setBalance(e.target.value)}
          />
        </label>
      </div>
      {changesFigures && (
        <p className="hint" role="note">
          Changing the starting balance or currency changes every figure shown for this account.
        </p>
      )}
      <label>
        Broker server time
        <input
          list="settings-server-times"
          value={serverTime}
          onChange={(e) => setServerTime(e.target.value)}
          placeholder="ny_close or an IANA zone"
        />
        <datalist id="settings-server-times">
          {SERVER_TIME_SUGGESTIONS.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
        <span className="hint">
          How to read the times in MT5 reports. It applies to later imports; trades already saved
          keep the times they were saved with.
        </span>
      </label>
      <label className="check">
        <input type="checkbox" checked={isDemo} onChange={(e) => setIsDemo(e.target.checked)} />
        Demo account
      </label>

      {update.isError && (
        <p role="alert" className="error">
          {update.error.message}
        </p>
      )}
      {update.isSuccess && !changed && (
        <p role="status" className="saved">
          Saved.
        </p>
      )}
      <div className="row actions">
        <button type="submit" className="button" disabled={!changed || update.isPending}>
          {update.isPending ? 'Saving…' : 'Save changes'}
        </button>
      </div>
    </form>
  )
}
