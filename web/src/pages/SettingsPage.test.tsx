import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { Account, ApiKey } from '../api/types'
import { ACCOUNT, API_KEYS, SUMMARY, curve } from '../test/fixtures'
import { HEALTH, mockApi, renderApp, type Call } from '../test/helpers'

const json = (call: Call) => JSON.parse(call.body ?? 'null') as Record<string, unknown>

function api(extra: Record<string, unknown> = {}) {
  // The account answers with whatever was last saved, like the real API.
  let current: Account = ACCOUNT
  let keys: ApiKey[] = API_KEYS
  const mock = mockApi({
    ...HEALTH,
    'GET /auth/me': { id: 1, email: 'trader@example.com' },
    'GET /accounts/1': () => ({ body: current }),
    'GET /accounts/1/summary': SUMMARY,
    'GET /accounts/1/equity-curve': curve(),
    'PATCH /accounts/1': (call: Call) => {
      current = { ...current, ...json(call) } as Account
      return { body: current }
    },
    'GET /accounts/1/api-keys': () => ({ body: keys }),
    'POST /accounts/1/api-keys': (call: Call) => {
      const label = (json(call).label as string | null) ?? null
      const created = { id: 9, prefix: 'ta_new00000', label, created_at: '2026-03-06T08:00:00Z', revoked_at: null }
      keys = [created, ...keys]
      return { status: 201, body: { ...created, key: 'ta_new00000_THE_SECRET_VALUE' } }
    },
    'DELETE /accounts/1/api-keys/7': () => {
      keys = keys.map((k) => (k.id === 7 ? { ...k, revoked_at: '2026-03-07T08:00:00Z' } : k))
      return { status: 204 }
    },
    ...extra,
  })
  const calls = (method: string, path: string) => mock.calls.filter((c) => c.method === method && c.path === path)
  return { ...mock, calls }
}

describe('account settings', () => {
  it('shows the saved values and cannot save until something changes', async () => {
    api()
    renderApp('/accounts/1/settings')
    const form = await screen.findByRole('form', { name: 'Account settings' })
    expect(within(form).getByLabelText('Name')).toHaveValue('Demo account')
    expect(within(form).getByLabelText('Broker (optional)')).toHaveValue('Example Broker')
    expect(within(form).getByLabelText('Currency')).toHaveValue('ZAR')
    expect(within(form).getByLabelText('Starting balance')).toHaveValue('10000.00')
    expect(within(form).getByLabelText(/^Broker server time/)).toHaveValue('ny_close')
    expect(within(form).getByLabelText('Demo account')).toBeChecked()
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(screen.queryByRole('radiogroup', { name: 'Period' })).toBeNull()
  })

  it('sends only the field that changed, then confirms and shows the new value in the header', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })

    await user.clear(within(form).getByLabelText('Name'))
    await user.type(within(form).getByLabelText('Name'), 'Renamed account')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))

    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent('Saved.')
    expect(calls('PATCH', '/accounts/1')).toHaveLength(1)
    expect(json(calls('PATCH', '/accounts/1')[0])).toEqual({ label: 'Renamed account' })
    expect(await screen.findByRole('heading', { level: 1, name: 'Renamed account' })).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('sends a changed balance, currency, server time, demo flag and a cleared broker together', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })

    await user.clear(within(form).getByLabelText('Broker (optional)'))
    await user.clear(within(form).getByLabelText('Currency'))
    await user.type(within(form).getByLabelText('Currency'), 'usd')
    await user.clear(within(form).getByLabelText('Starting balance'))
    await user.type(within(form).getByLabelText('Starting balance'), '12500.50')
    await user.clear(within(form).getByLabelText(/^Broker server time/))
    await user.type(within(form).getByLabelText(/^Broker server time/), 'Europe/Athens')
    await user.click(within(form).getByLabelText('Demo account'))
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))

    await screen.findByText('Saved.')
    expect(json(calls('PATCH', '/accounts/1')[0])).toEqual({
      broker: null,
      currency: 'USD',
      starting_balance: '12500.50',
      server_timezone: 'Europe/Athens',
      is_demo: false,
    })
  })

  it('warns that a new balance or currency changes every figure, and only then', async () => {
    api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })
    expect(screen.queryByRole('note')).toBeNull()

    await user.type(within(form).getByLabelText('Name'), ' 2')
    expect(screen.queryByRole('note')).toBeNull()

    await user.clear(within(form).getByLabelText('Starting balance'))
    await user.type(within(form).getByLabelText('Starting balance'), '20000')
    expect(screen.getByRole('note')).toHaveTextContent('changes every figure')
    await user.clear(within(form).getByLabelText('Starting balance'))
    await user.type(within(form).getByLabelText('Starting balance'), '10000')
    expect(screen.queryByRole('note')).toBeNull()
  })

  it('warns when only the currency changes', async () => {
    api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })
    await user.clear(within(form).getByLabelText('Currency'))
    await user.type(within(form).getByLabelText('Currency'), 'USD')
    expect(screen.getByRole('note')).toHaveTextContent('changes every figure')
  })

  it('stops saying Saved as soon as there is something new to save', async () => {
    api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })
    await user.type(within(form).getByLabelText('Name'), ' B')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    await screen.findByText('Saved.')
    await user.type(within(form).getByLabelText('Name'), 'C')
    expect(screen.queryByText('Saved.')).toBeNull()
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('shows the API’s reason when a change is refused, and keeps what was typed', async () => {
    api({ 'PATCH /accounts/1': { status: 409, body: { detail: 'you already have an account called "Other"' } } })
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })
    await user.clear(within(form).getByLabelText('Name'))
    await user.type(within(form).getByLabelText('Name'), 'Other')
    await user.click(within(form).getByRole('button', { name: 'Save changes' }))
    expect(await within(form).findByRole('alert')).toHaveTextContent('you already have an account called "Other"')
    expect(within(form).getByLabelText('Name')).toHaveValue('Other')
    expect(within(form).queryByText('Saved.')).toBeNull()
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled()
  })

  it('does not send anything for a change that is only capitals or spaces', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    const form = await screen.findByRole('form', { name: 'Account settings' })
    await user.clear(within(form).getByLabelText('Currency'))
    await user.type(within(form).getByLabelText('Currency'), 'zar')
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(calls('PATCH', '/accounts/1')).toHaveLength(0)
  })
})

describe('API keys', () => {
  it('lists the keys with a short prefix, label and status, never a secret', async () => {
    api()
    renderApp('/accounts/1/settings')
    const table = await screen.findByRole('table', { name: 'API keys for this account' })
    const rows = within(table).getAllByRole('row').slice(1)
    expect(rows).toHaveLength(2)
    expect(rows[0]).toHaveTextContent('ta_ab12cd34…')
    expect(rows[0]).toHaveTextContent('MT5 EA')
    expect(rows[0]).toHaveTextContent('Active')
    expect(within(rows[0]).getByRole('button', { name: 'Revoke key ta_ab12cd34' })).toBeInTheDocument()
    expect(rows[1]).toHaveTextContent('ta_zz99yy88…')
    expect(rows[1]).toHaveTextContent(/Revoked 10 Feb 2026/)
    expect(within(rows[1]).queryByRole('button')).toBeNull() // a revoked key cannot be revoked again
  })

  it('says when there are no keys', async () => {
    api({ 'GET /accounts/1/api-keys': [] })
    renderApp('/accounts/1/settings')
    expect(await screen.findByText('No keys yet.')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: 'API keys for this account' })).toBeNull()
  })

  it('creates a key with a label, shows the secret once, and forgets it when dismissed', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })

    await user.type(screen.getByLabelText('Label (optional)'), 'Laptop script')
    await user.click(screen.getByRole('button', { name: 'Create key' }))

    const secret = await screen.findByRole('textbox', { name: 'New API key' })
    expect(secret).toHaveValue('ta_new00000_THE_SECRET_VALUE')
    expect(secret).toHaveAttribute('readonly')
    expect(screen.getByRole('status', { name: 'New key' })).toHaveTextContent('shown only once')
    expect(json(calls('POST', '/accounts/1/api-keys')[0])).toEqual({ label: 'Laptop script' })
    expect(screen.getByLabelText('Label (optional)')).toHaveValue('')
    // The list is fetched again and shows the new key by its prefix only.
    expect(await screen.findByText('ta_new00000…')).toBeInTheDocument()
    expect(within(screen.getByRole('table')).queryByText(/THE_SECRET_VALUE/)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'I have saved it' }))
    expect(screen.queryByRole('textbox', { name: 'New API key' })).toBeNull()
    expect(document.body).not.toHaveTextContent('THE_SECRET_VALUE')
  })

  it('sends no label when none is typed', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })
    await user.click(screen.getByRole('button', { name: 'Create key' }))
    await screen.findByRole('textbox', { name: 'New API key' })
    expect(json(calls('POST', '/accounts/1/api-keys')[0])).toEqual({ label: null })
  })

  it('copies the secret on request, and says when copying is not possible', async () => {
    api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })
    await user.click(screen.getByRole('button', { name: 'Create key' }))
    await screen.findByRole('textbox', { name: 'New API key' })

    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByText('Copied.')).toBeInTheDocument()
    expect(await navigator.clipboard.readText()).toBe('ta_new00000_THE_SECRET_VALUE')

    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('blocked'))
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByText(/Could not copy automatically/)).toBeInTheDocument()
    expect(screen.queryByText('Copied.')).toBeNull()
  })

  it('shows the API’s reason when a key cannot be created', async () => {
    api({ 'POST /accounts/1/api-keys': { status: 409, body: { detail: 'this account already has 10 active keys' } } })
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })
    await user.click(screen.getByRole('button', { name: 'Create key' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('this account already has 10 active keys')
    expect(screen.queryByRole('textbox', { name: 'New API key' })).toBeNull()
  })

  it('asks before revoking, and lets you keep the key', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })

    await user.click(screen.getByRole('button', { name: 'Revoke key ta_ab12cd34' }))
    expect(screen.getByText(/stops working/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Keep it' }))
    expect(screen.queryByText(/stops working/)).toBeNull()
    expect(calls('DELETE', '/accounts/1/api-keys/7')).toHaveLength(0)
  })

  it('revokes after confirmation and shows the key as revoked', async () => {
    const { calls } = api()
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })

    await user.click(screen.getByRole('button', { name: 'Revoke key ta_ab12cd34' }))
    await user.click(screen.getByRole('button', { name: 'Yes, revoke' }))

    await waitFor(() => expect(calls('DELETE', '/accounts/1/api-keys/7')).toHaveLength(1))
    const row = (await screen.findByText('ta_ab12cd34…')).closest('tr')!
    await waitFor(() => expect(row).toHaveTextContent(/Revoked 7 Mar 2026/))
    expect(within(row).queryByRole('button')).toBeNull()
  })

  it('reports a failed revoke and a failed list', async () => {
    api({
      'DELETE /accounts/1/api-keys/7': { status: 500, body: { detail: 'Server broke' } },
    })
    renderApp('/accounts/1/settings')
    const user = userEvent.setup()
    await screen.findByRole('table', { name: 'API keys for this account' })
    await user.click(screen.getByRole('button', { name: 'Revoke key ta_ab12cd34' }))
    await user.click(screen.getByRole('button', { name: 'Yes, revoke' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not revoke the key: Server broke')
  })

  it('reports a list that cannot be loaded', async () => {
    api({ 'GET /accounts/1/api-keys': { status: 500, body: { detail: 'Server broke' } } })
    renderApp('/accounts/1/settings')
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the keys: Server broke')
  })
})
