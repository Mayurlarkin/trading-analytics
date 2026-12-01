import { useState, type FormEvent } from 'react'
import { useApiKeys, useCreateApiKey, useRevokeApiKey } from '../api/queries'
import type { ApiKeyCreated } from '../api/types'
import { formatDate } from '../lib/format'

export function ApiKeysCard({ accountId }: { accountId: number }) {
  const keys = useApiKeys(accountId)
  const create = useCreateApiKey(accountId)
  const revoke = useRevokeApiKey(accountId)

  const [label, setLabel] = useState('')
  // The secret exists only here, for as long as this panel is open: the API never shows it again.
  const [fresh, setFresh] = useState<ApiKeyCreated | null>(null)
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null)
  const [confirming, setConfirming] = useState<number | null>(null)

  function issue(event: FormEvent) {
    event.preventDefault()
    create.mutate(label.trim() || null, {
      onSuccess: (key) => {
        setFresh(key)
        setCopied(null)
        setLabel('')
      },
    })
  }

  async function copy(secret: string) {
    try {
      await navigator.clipboard.writeText(secret)
      setCopied('yes')
    } catch {
      setCopied('no')
    }
  }

  return (
    <section className="card" aria-label="API keys">
      <h2>API keys</h2>
      <p className="muted">
        A key lets the reporter EA or a script send trades to this account (it goes in the{' '}
        <code>X-API-Key</code> header, or the EA&apos;s API key setting). A key can send trades and
        nothing else: it cannot read anything.
      </p>

      {fresh && (
        <div className="new-key" role="status" aria-label="New key">
          <p>
            <strong>Copy this key now.</strong> It is shown only once and cannot be looked up later.
          </p>
          <div className="row actions">
            <input
              readOnly
              aria-label="New API key"
              value={fresh.key}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button type="button" className="button secondary" onClick={() => void copy(fresh.key)}>
              Copy
            </button>
          </div>
          {copied === 'yes' && <p className="saved">Copied.</p>}
          {copied === 'no' && (
            <p className="error">Could not copy automatically. Select the key and copy it by hand.</p>
          )}
          <button type="button" className="button" onClick={() => setFresh(null)}>
            I have saved it
          </button>
        </div>
      )}

      <form onSubmit={issue} className="form key-form" aria-label="Create an API key">
        <div className="row actions">
          <label>
            Label (optional)
            <input
              maxLength={64}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="MT5 EA"
            />
          </label>
          <button type="submit" className="button" disabled={create.isPending}>
            {create.isPending ? 'Creating…' : 'Create key'}
          </button>
        </div>
        {create.isError && (
          <p role="alert" className="error">
            {create.error.message}
          </p>
        )}
      </form>

      {keys.isPending && <p className="muted">Loading keys…</p>}
      {keys.isError && (
        <p role="alert" className="error">
          Could not load the keys: {keys.error.message}
        </p>
      )}
      {revoke.isError && (
        <p role="alert" className="error">
          Could not revoke the key: {revoke.error.message}
        </p>
      )}

      {keys.data && keys.data.length === 0 && <p className="muted">No keys yet.</p>}
      {keys.data && keys.data.length > 0 && (
        <div className="table-wrap">
          <table className="data-table">
            <caption className="visually-hidden">API keys for this account</caption>
            <thead>
              <tr>
                <th scope="col">Key</th>
                <th scope="col">Label</th>
                <th scope="col">Created</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {keys.data.map((key) => (
                <tr key={key.id} className={key.revoked_at ? 'is-revoked' : undefined}>
                  <td>
                    <code>{key.prefix}…</code>
                  </td>
                  <td>{key.label ?? '—'}</td>
                  <td>{formatDate(key.created_at)}</td>
                  <td>{key.revoked_at ? `Revoked ${formatDate(key.revoked_at)}` : 'Active'}</td>
                  <td>
                    {!key.revoked_at &&
                      (confirming === key.id ? (
                        <span className="confirm">
                          Revoke it? The EA or script using it stops working.{' '}
                          <button
                            type="button"
                            className="link-button"
                            disabled={revoke.isPending}
                            onClick={() =>
                              revoke.mutate(key.id, { onSettled: () => setConfirming(null) })
                            }
                          >
                            Yes, revoke
                          </button>{' '}
                          <button type="button" className="link-button" onClick={() => setConfirming(null)}>
                            Keep it
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="link-button"
                          aria-label={`Revoke key ${key.prefix}`}
                          onClick={() => setConfirming(key.id)}
                        >
                          Revoke
                        </button>
                      ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
