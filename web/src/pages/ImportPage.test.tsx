import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ACCOUNT, SUMMARY, curve, importResult } from '../test/fixtures'
import { HEALTH, mockApi, renderApp, type Call } from '../test/helpers'

type Reply = { body?: unknown; status?: number }

function api(onImport: (call: Call) => Reply, account = ACCOUNT) {
  const mock = mockApi({
    ...HEALTH,
    'GET /auth/me': { id: 1, email: 'trader@example.com' },
    'GET /accounts/1': account,
    'GET /accounts/1/summary': SUMMARY,
    'GET /accounts/1/equity-curve': curve(),
    'POST /accounts/1/import/mt5-report': onImport,
  })
  const imports = () => mock.calls.filter((c) => c.path === '/accounts/1/import/mt5-report')
  const query = (call: Call) => new URLSearchParams(call.search)
  return { ...mock, imports, query }
}

const report = () => new File(['fake'], 'report.xlsx')

async function pick(user: ReturnType<typeof userEvent.setup>, file = report()) {
  await user.upload(screen.getByLabelText('Report file'), file)
  return file
}

const byDryRun = (call: Call) => {
  const dry = new URLSearchParams(call.search).get('dry_run') === 'true'
  return { body: importResult({ dry_run: dry }) }
}

describe('the import page', () => {
  it('starts with the account’s own server time filled in and nothing to check yet', async () => {
    api(byDryRun)
    renderApp('/accounts/1/import')
    expect(await screen.findByRole('form', { name: 'Import an MT5 report' })).toBeInTheDocument()
    expect(screen.getByLabelText(/^Broker server time/)).toHaveValue('ny_close')
    expect(screen.getByRole('button', { name: 'Check the file' })).toBeDisabled()
    expect(screen.queryByRole('region', { name: 'Check result' })).toBeNull()
    expect(screen.queryByRole('radiogroup', { name: 'Period' })).toBeNull()
  })

  it('checks the file first: sends it as a dry run, saves nothing, and shows what would happen', async () => {
    const { imports, query } = api(byDryRun)
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    const file = await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))

    const result = await screen.findByRole('region', { name: 'Check result' })
    expect(result).toHaveTextContent('Nothing has been saved yet')
    expect(within(result).getByText('Positions in the report').nextSibling).toHaveTextContent('12')
    expect(within(result).getByText('New').nextSibling).toHaveTextContent('10')
    expect(within(result).getByText('Updated').nextSibling).toHaveTextContent('2')
    expect(within(result).getByText('Already saved').nextSibling).toHaveTextContent('0')
    expect(result).toHaveTextContent('Times were read as ny_close')
    expect(result).toHaveTextContent('Example Broker Ltd')

    expect(imports()).toHaveLength(1)
    const call = imports()[0]
    expect(query(call).get('dry_run')).toBe('true')
    expect(query(call).get('server_time')).toBe('ny_close')
    expect(call.upload?.get('file')).toBe(file)
    expect(screen.getByRole('button', { name: 'Import 12 positions' })).toBeEnabled()
  })

  it('imports for real only after a check, and then links to the results', async () => {
    const { imports, query, calls } = api((call) =>
      new URLSearchParams(call.search).get('dry_run') === 'true'
        ? { body: importResult() }
        : { body: importResult({ dry_run: false, created: 10, updated: 2 }) },
    )
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    const accountCallsBefore = calls.filter((c) => c.path === '/accounts/1').length
    expect(accountCallsBefore).toBe(1) // checking did not refresh anything

    await user.click(await screen.findByRole('button', { name: 'Import 12 positions' }))
    const done = await screen.findByRole('status')
    expect(done).toHaveTextContent('Import finished')
    expect(within(done).getByRole('link', { name: 'See the trades' })).toHaveAttribute('href', '/accounts/1/trades')
    expect(within(done).getByRole('link', { name: 'See the overview' })).toHaveAttribute('href', '/accounts/1')

    expect(imports()).toHaveLength(2)
    expect(query(imports()[1]).get('dry_run')).toBe('false')
    expect(screen.queryByRole('region', { name: 'Check result' })).toBeNull()
    // The account (trade count) and everything computed from it is fetched again.
    await waitFor(() => expect(calls.filter((c) => c.path === '/accounts/1').length).toBeGreaterThan(accountCallsBefore))
  })

  it('asks for a new check when the file or the server time changes', async () => {
    api(byDryRun)
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    await screen.findByRole('button', { name: 'Import 12 positions' })

    await user.clear(screen.getByLabelText(/^Broker server time/))
    await user.type(screen.getByLabelText(/^Broker server time/), 'UTC')
    expect(screen.queryByRole('button', { name: /^Import \d+ positions$/ })).toBeNull()
    expect(screen.queryByRole('region', { name: 'Check result' })).toBeNull()

    // Putting it back brings the same check back: it is still true for that file and rule.
    await user.clear(screen.getByLabelText(/^Broker server time/))
    await user.type(screen.getByLabelText(/^Broker server time/), 'ny_close')
    expect(screen.getByRole('button', { name: 'Import 12 positions' })).toBeInTheDocument()

    await pick(user, new File(['another one'], 'other.xlsx'))
    expect(screen.queryByRole('button', { name: /^Import \d+ positions$/ })).toBeNull()
  })

  it('says so, and offers no import, when everything in the file is already saved', async () => {
    api(() => ({ body: importResult({ created: 0, updated: 0, unchanged: 12 }) }))
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    expect(await screen.findByText(/Nothing to import/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Import/ })).toBeNull()
  })

  it('still offers the import when the file only updates positions already saved', async () => {
    api(() => ({ body: importResult({ created: 0, updated: 3, unchanged: 9 }) }))
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    expect(await screen.findByRole('button', { name: 'Import 3 positions' })).toBeEnabled()
    expect(screen.queryByText(/Nothing to import/)).toBeNull()
  })

  it('shows the warnings the API gives, such as a report in another currency', async () => {
    api(() => ({
      body: importResult({
        report: { currency: 'USD', company: null, account_kind: null, margin_mode: null },
        warnings: ['report currency is USD but this account is set to ZAR', '3 rows had no stop loss'],
      }),
    }))
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    const result = await screen.findByRole('region', { name: 'Check result' })
    const warnings = within(result).getAllByRole('listitem').map((item) => item.textContent)
    expect(warnings).toEqual(['report currency is USD but this account is set to ZAR', '3 rows had no stop loss'])
    // Still importable: warnings inform, they do not block.
    expect(within(result).getByRole('button', { name: 'Import 12 positions' })).toBeEnabled()
  })

  it('lists the first rows of a rejected report and counts the rest', async () => {
    const errors = Array.from({ length: 12 }, (_, i) => ({ row: i + 5, message: `bad value ${i}` }))
    api(() => ({
      status: 422,
      body: { detail: { message: 'the report has invalid rows; nothing was imported', total_errors: 15, errors } },
    }))
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('the report has invalid rows; nothing was imported')
    expect(within(alert).getAllByRole('listitem')).toHaveLength(10)
    expect(within(alert).getByText('Row 5: bad value 0')).toBeInTheDocument()
    expect(alert).toHaveTextContent('…and 5 more.')
    expect(screen.queryByRole('button', { name: /^Import \d+/ })).toBeNull()
  })

  it('shows a plain error (a file that is not a report, a server-time problem)', async () => {
    api(() => ({ status: 400, body: { detail: 'this does not look like an MT5 report' } }))
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('this does not look like an MT5 report')
  })

  it('clears an old error when another file is chosen', async () => {
    api(() => ({ status: 400, body: { detail: 'this does not look like an MT5 report' } }))
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    await screen.findByRole('alert')
    await pick(user, new File(['b'], 'b.xlsx'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('needs a server time when the account has none, and sends the one typed', async () => {
    const { imports, query } = api(byDryRun, { ...ACCOUNT, server_timezone: null })
    renderApp('/accounts/1/import')
    const user = userEvent.setup()
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    expect(screen.getByLabelText(/^Broker server time/)).toHaveValue('')
    expect(screen.getByLabelText(/^Broker server time/)).toBeRequired()
    await pick(user)
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    expect(imports()).toHaveLength(0) // the form refuses to send without it

    await user.type(screen.getByLabelText(/^Broker server time/), 'Europe/Athens')
    await user.click(screen.getByRole('button', { name: 'Check the file' }))
    await screen.findByRole('region', { name: 'Check result' })
    expect(query(imports()[0]).get('server_time')).toBe('Europe/Athens')
  })

  it('does not insist on a server time when the account has one', async () => {
    api(byDryRun)
    renderApp('/accounts/1/import')
    await screen.findByRole('form', { name: 'Import an MT5 report' })
    expect(screen.getByLabelText(/^Broker server time/)).not.toBeRequired()
  })

  it('can be reached for an account with no trades yet, which is where it is needed', async () => {
    api(byDryRun, { ...ACCOUNT, trade_count: 0, last_close_time: null })
    renderApp('/accounts/1')
    const user = userEvent.setup()
    expect(await screen.findByRole('heading', { name: 'No trades yet' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Import tab' }))
    expect(await screen.findByRole('form', { name: 'Import an MT5 report' })).toBeInTheDocument()
  })
})
