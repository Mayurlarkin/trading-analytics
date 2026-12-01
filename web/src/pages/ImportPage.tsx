import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ApiError } from '../api/http'
import { useImportReport } from '../api/queries'
import type { ImportRejection, ImportResult } from '../api/types'
import { SERVER_TIME_SUGGESTIONS } from '../lib/serverTime'
import type { AccountContext } from './AccountLayout'

const ROWS_SHOWN = 10

function isRejection(detail: unknown): detail is ImportRejection {
  return (
    typeof detail === 'object' &&
    detail !== null &&
    'errors' in detail &&
    Array.isArray((detail as ImportRejection).errors)
  )
}

function ImportError({ error }: { error: Error }) {
  const detail = error instanceof ApiError ? error.detail : null
  if (isRejection(detail)) {
    const shown = detail.errors.slice(0, ROWS_SHOWN)
    const hidden = detail.total_errors - shown.length
    return (
      <div role="alert" className="error">
        <p>{detail.message}.</p>
        <ul>
          {shown.map((row) => (
            <li key={`${row.row}-${row.message}`}>
              Row {row.row}: {row.message}
            </li>
          ))}
        </ul>
        {hidden > 0 && <p>…and {hidden} more.</p>}
      </div>
    )
  }
  return (
    <p role="alert" className="error">
      {error.message}
    </p>
  )
}

function Counts({ result }: { result: ImportResult }) {
  return (
    <dl className="counts">
      <div>
        <dt>Positions in the report</dt>
        <dd>{result.positions_in_report}</dd>
      </div>
      <div>
        <dt>New</dt>
        <dd>{result.created}</dd>
      </div>
      <div>
        <dt>Updated</dt>
        <dd>{result.updated}</dd>
      </div>
      <div>
        <dt>Already saved</dt>
        <dd>{result.unchanged}</dd>
      </div>
    </dl>
  )
}

/** Names the file and the rule it was checked with, so a changed file or rule is noticed. */
function fingerprint(file: File, serverTime: string): string {
  return [file.name, file.size, file.lastModified, serverTime.trim()].join('|')
}

export function ImportPage() {
  const { account } = useOutletContext<AccountContext>()
  const importReport = useImportReport(account.id)

  const [file, setFile] = useState<File | null>(null)
  const [serverTime, setServerTime] = useState(account.server_timezone ?? '')
  const [checked, setChecked] = useState<{ key: string; result: ImportResult } | null>(null)
  const [imported, setImported] = useState<{ key: string; result: ImportResult } | null>(null)

  const key = file ? fingerprint(file, serverTime) : null
  // A check or an import only counts for the file and rule it was made with.
  const preview = key !== null && checked?.key === key ? checked.result : null
  const finished = key !== null && imported?.key === key ? imported.result : null
  const busy = importReport.isPending
  const checking = busy && importReport.variables?.dryRun === true

  function onFile(event: ChangeEvent<HTMLInputElement>) {
    setFile(event.target.files?.[0] ?? null)
    importReport.reset()
  }

  function check(event: FormEvent) {
    event.preventDefault()
    if (!file || key === null) return
    importReport.mutate(
      { file, serverTime, dryRun: true },
      { onSuccess: (result) => setChecked({ key, result }) },
    )
  }

  function run() {
    if (!file || key === null) return
    importReport.mutate(
      { file, serverTime, dryRun: false },
      { onSuccess: (result) => setImported({ key, result }) },
    )
  }

  const nothingToDo = preview !== null && preview.created + preview.updated === 0

  return (
    <section aria-label="Import">
      <form onSubmit={check} className="card form" aria-label="Import an MT5 report">
        <h2>Import an MT5 report</h2>
        <p className="muted">
          In MetaTrader 5, open the History tab and export a report as Excel (.xlsx). Only the
          positions are used. Importing the same file again is safe: trades are matched on their
          ticket number.
        </p>
        <label>
          Report file
          <input type="file" accept=".xlsx" onChange={onFile} />
        </label>
        <label>
          Broker server time
          <input
            list="import-server-times"
            required={!account.server_timezone}
            value={serverTime}
            onChange={(event) => setServerTime(event.target.value)}
            placeholder="ny_close or an IANA zone"
          />
          <datalist id="import-server-times">
            {SERVER_TIME_SUGGESTIONS.map((zone) => (
              <option key={zone} value={zone} />
            ))}
          </datalist>
          <span className="hint">
            MT5 reports carry no time zone, so say how to read them. <code>ny_close</code> means
            New York + 7 hours.
            {account.server_timezone
              ? ' This is the rule saved for the account; it is used if you leave the box as is.'
              : ' The account has no rule saved yet, so one is needed.'}
          </span>
        </label>
        <div className="row actions">
          <button type="submit" className="button" disabled={busy || !file}>
            {checking ? 'Checking…' : 'Check the file'}
          </button>
        </div>
        <p className="hint muted">Checking saves nothing: you see what would happen first.</p>
      </form>

      {importReport.isError && <ImportError error={importReport.error} />}

      {preview && !finished && (
        <div className="card" role="region" aria-label="Check result">
          <h2>The file is valid. Nothing has been saved yet.</h2>
          <Counts result={preview} />
          <p className="muted">
            Times were read as <code>{preview.server_time}</code>
            {preview.report.company ? `. Report from ${preview.report.company}` : ''}
            {preview.report.currency ? ` (${preview.report.currency})` : ''}.
          </p>
          {preview.warnings.length > 0 && (
            <ul className="warnings">
              {preview.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          )}
          {nothingToDo ? (
            <p>Nothing to import: every position in this file is already saved.</p>
          ) : (
            <div className="row actions">
              <button type="button" className="button" disabled={busy} onClick={run}>
                {busy ? 'Importing…' : `Import ${preview.created + preview.updated} positions`}
              </button>
            </div>
          )}
        </div>
      )}

      {finished && (
        <div className="card" role="status">
          <h2>Import finished</h2>
          <Counts result={finished} />
          <p>
            <Link to={`/accounts/${account.id}`}>See the overview</Link> ·{' '}
            <Link to={`/accounts/${account.id}/trades`}>See the trades</Link>
          </p>
        </div>
      )}
    </section>
  )
}
