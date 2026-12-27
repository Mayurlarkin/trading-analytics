import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { ACCOUNT, ME, SUMMARY } from '../test/fixtures'
import { HEALTH, mockApi, renderApp } from '../test/helpers'

const DEMO_ME = { ...ME, email: 'demo@demo.invalid', read_only: true }

describe('the demo login', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })

  it('offers the demo only when the API says one is available', async () => {
    mockApi({ ...HEALTH, 'GET /auth/options': { demo_available: false } })
    renderApp('/login', { token: null })
    expect(await screen.findByRole('form', { name: 'Log in' })).toBeInTheDocument()
    await waitFor(() => expect(globalThis.fetch).toHaveBeenCalledWith(expect.stringContaining('/auth/options'), expect.anything()))
    expect(screen.queryByRole('button', { name: 'Try the demo' })).toBeNull()
  })

  it('shows no demo button when the options cannot be loaded', async () => {
    mockApi({ ...HEALTH }) // /auth/options answers 404
    renderApp('/login', { token: null })
    expect(await screen.findByRole('form', { name: 'Log in' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Try the demo' })).toBeNull()
  })

  it('signs in without a password and lands on the accounts', async () => {
    const { calls } = mockApi({
      ...HEALTH,
      'GET /auth/options': { demo_available: true },
      'POST /auth/demo': { access_token: 'demo-token', token_type: 'bearer', expires_in: 3600 },
      'GET /auth/me': DEMO_ME,
      'GET /accounts': [ACCOUNT],
    })
    renderApp('/login', { token: null })
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Try the demo' }))

    expect(await screen.findByRole('heading', { name: 'Accounts' })).toBeInTheDocument()
    const demoCall = calls.find((c) => c.path === '/auth/demo')
    expect(demoCall?.method).toBe('POST')
    // The page can show its heading a moment before the "who am I" request has been sent, so
    // wait for that request instead of assuming it is already in the list.
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/auth/me')?.headers.Authorization).toBe('Bearer demo-token'),
    )
    expect(sessionStorage.getItem('ta.token')).toBe('demo-token')
  })

  it('says so when the demo cannot be opened', async () => {
    mockApi({
      ...HEALTH,
      'GET /auth/options': { demo_available: true },
      'POST /auth/demo': {
        status: 429,
        body: { detail: 'too many demo sessions from this address; try again later' },
      },
    })
    renderApp('/login', { token: null })
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Try the demo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('too many demo sessions')
    expect(screen.getByRole('button', { name: 'Try the demo' })).toBeEnabled()
  })
})

describe('inside the read-only demo', () => {
  const routes = {
    ...HEALTH,
    'GET /auth/me': DEMO_ME,
    'GET /accounts': [ACCOUNT],
    'GET /accounts/1': ACCOUNT,
    'GET /accounts/1/summary': SUMMARY,
  }

  it('says it is a demo and hides the way to create accounts', async () => {
    mockApi(routes)
    renderApp('/')
    expect(await screen.findByRole('status')).toHaveTextContent(/read-only demo/i)
    await screen.findByRole('link', { name: ACCOUNT.label })
    expect(screen.queryByRole('button', { name: 'New account' })).toBeNull()
  })

  it('does not offer an empty demo a way to create its first account', async () => {
    mockApi({ ...routes, 'GET /accounts': [] })
    renderApp('/')
    await screen.findByRole('status')
    await waitFor(() => expect(screen.queryByText('Loading accounts…')).toBeNull())
    expect(screen.queryByRole('button', { name: /create your first account/i })).toBeNull()
  })

  it('drops the Import and Settings tabs', async () => {
    mockApi({ ...routes, 'GET /accounts/1/equity-curve': { points: [] } })
    renderApp('/accounts/1')
    const tabs = await screen.findByRole('navigation', { name: 'Account sections' })
    expect(within(tabs).getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Overview',
      'Trades',
      'Breakdown',
    ])
  })

  it.each(['import', 'settings'])('refuses a direct visit to /%s politely', async (page) => {
    mockApi(routes)
    renderApp(`/accounts/1/${page}`)
    expect(await screen.findByRole('heading', { name: 'Not available in the demo' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Broker server time')).toBeNull()
  })
})

describe('outside the demo', () => {
  it('shows no banner and keeps every tab', async () => {
    mockApi({
      ...HEALTH,
      'GET /auth/me': ME,
      'GET /accounts': [ACCOUNT],
      'GET /accounts/1': ACCOUNT,
    })
    renderApp('/accounts/1')
    const tabs = await screen.findByRole('navigation', { name: 'Account sections' })
    expect(within(tabs).getAllByRole('link')).toHaveLength(5)
    expect(screen.queryByText(/read-only demo/i)).toBeNull()
  })
})
