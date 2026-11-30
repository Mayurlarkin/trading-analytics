import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ACCOUNT, INSTRUMENT_BREAKDOWN, SUMMARY, curve, trade, tradesPage } from '../test/fixtures'
import { HEALTH, mockApi, renderApp } from '../test/helpers'

function api(extra: Record<string, unknown> = {}) {
  return mockApi({
    ...HEALTH,
    'GET /auth/me': { id: 1, email: 'trader@example.com' },
    'GET /accounts/1': ACCOUNT,
    'GET /accounts/1/summary': SUMMARY,
    'GET /accounts/1/equity-curve': curve(),
    'GET /accounts/1/trades': tradesPage([trade(501)]),
    'GET /accounts/1/breakdown': INSTRUMENT_BREAKDOWN,
    ...extra,
  })
}

const tab = (name: string) => within(screen.getByRole('navigation', { name: 'Account sections' })).getByRole('link', { name })

describe('the account tabs', () => {
  it('shows three tabs and marks the current one', async () => {
    api()
    renderApp('/accounts/1')
    expect(await screen.findByRole('heading', { name: 'Demo account' })).toBeInTheDocument()
    expect(tab('Overview')).toHaveAttribute('href', '/accounts/1')
    expect(tab('Trades')).toHaveAttribute('href', '/accounts/1/trades')
    expect(tab('Breakdown')).toHaveAttribute('href', '/accounts/1/breakdown')
    expect(tab('Overview')).toHaveAttribute('aria-current', 'page')
    expect(tab('Trades')).not.toHaveAttribute('aria-current')
  })

  it('moves between the tabs without reloading the account', async () => {
    const { calls } = api()
    renderApp('/accounts/1')
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Demo account' })

    await user.click(tab('Trades'))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(tab('Trades')).toHaveAttribute('aria-current', 'page')
    expect(tab('Overview')).not.toHaveAttribute('aria-current')

    await user.click(tab('Breakdown'))
    expect(await screen.findByRole('radiogroup', { name: 'Group by' })).toBeInTheDocument()
    expect(calls.filter((c) => c.path === '/accounts/1')).toHaveLength(1)
  })

  it('goes straight to a tab given in the address', async () => {
    api()
    renderApp('/accounts/1/breakdown')
    expect(await screen.findByRole('radiogroup', { name: 'Group by' })).toBeInTheDocument()
    expect(tab('Breakdown')).toHaveAttribute('aria-current', 'page')
  })

  it('keeps the chosen period when changing tab, and uses it for the requests', async () => {
    const { calls } = api()
    renderApp('/accounts/1?period=90')
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Demo account' })

    expect(screen.getByRole('radio', { name: 'Last 90 days' })).toBeChecked()
    expect(tab('Trades')).toHaveAttribute('href', '/accounts/1/trades?period=90')

    await user.click(tab('Trades'))
    await screen.findByRole('table')
    expect(screen.getByRole('radio', { name: 'Last 90 days' })).toBeChecked()
    const request = calls.filter((c) => c.path === '/accounts/1/trades').at(-1)!
    expect(new URLSearchParams(request.search).get('closed_from')).not.toBeNull()
  })

  it('writes a new period into the address so the tabs carry it', async () => {
    api()
    renderApp('/accounts/1')
    const user = userEvent.setup()
    await screen.findByRole('heading', { name: 'Demo account' })

    await user.click(screen.getByRole('radio', { name: 'Last 30 days' }))
    expect(tab('Breakdown')).toHaveAttribute('href', '/accounts/1/breakdown?period=30')
    await user.click(screen.getByRole('radio', { name: 'All time' }))
    expect(tab('Breakdown')).toHaveAttribute('href', '/accounts/1/breakdown')
  })

  it('treats an unknown period in the address as all time', async () => {
    const { calls } = api()
    renderApp('/accounts/1?period=banana')
    await screen.findByRole('heading', { name: 'Demo account' })
    expect(screen.getByRole('radio', { name: 'All time' })).toBeChecked()
    await screen.findByText('Net profit', { selector: '.hero-label' })
    expect(calls.find((c) => c.path === '/accounts/1/summary')!.search).toBe('')
  })

  it('shows no tabs, only a message, for an account without trades', async () => {
    api({ 'GET /accounts/1': { ...ACCOUNT, trade_count: 0, last_close_time: null } })
    renderApp('/accounts/1/trades')
    expect(await screen.findByRole('heading', { name: 'No trades yet' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Account sections' })).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('says so when the account does not exist, whichever tab was asked for', async () => {
    api({ 'GET /accounts/1': { status: 404, body: { detail: 'Account not found' } } })
    renderApp('/accounts/1/breakdown')
    expect(await screen.findByRole('alert')).toHaveTextContent('That account does not exist.')
    expect(screen.queryByRole('navigation', { name: 'Account sections' })).toBeNull()
  })
})
