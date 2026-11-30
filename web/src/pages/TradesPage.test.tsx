import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ACCOUNT, INSTRUMENT_BREAKDOWN, trade, tradesPage } from '../test/fixtures'
import { HEALTH, mockApi, renderApp, type Call } from '../test/helpers'

type TradeRoute = (call: Call) => { body?: unknown; status?: number }

function api(onTrades: TradeRoute = () => ({ body: tradesPage([trade(501)]) })) {
  const mock = mockApi({
    ...HEALTH,
    'GET /auth/me': { id: 1, email: 'trader@example.com' },
    'GET /accounts/1': ACCOUNT,
    'GET /accounts/1/breakdown': INSTRUMENT_BREAKDOWN,
    'GET /accounts/1/trades': onTrades,
  })
  const tradeCalls = () => mock.calls.filter((c) => c.path === '/accounts/1/trades').map((c) => new URLSearchParams(c.search))
  const lastCall = () => tradeCalls().at(-1)!
  return { ...mock, tradeCalls, lastCall }
}

const rowsOf = () => within(screen.getAllByRole('rowgroup')[1]).getAllByRole('row')

describe('the trades table', () => {
  it('asks for the newest 50 closed trades first', async () => {
    const { lastCall } = api()
    renderApp('/accounts/1/trades')
    await screen.findByRole('table')
    const q = lastCall()
    expect(q.get('sort')).toBe('close_time')
    expect(q.get('order')).toBe('desc')
    expect(q.get('limit')).toBe('50')
    expect(q.get('offset')).toBe('0')
    expect(q.has('symbol')).toBe(false)
    expect(q.has('direction')).toBe(false)
    expect(q.has('result')).toBe(false)
  })

  it('shows each trade with signed amounts, costs added together, and the broker symbol on hover', async () => {
    api(() => ({
      body: tradesPage([
        trade(501),
        trade(502, { direction: 'sell', instrument: 'XAUUSD', symbol: 'XAUUSD.r', volume: '1.50', profit: '-80.00', commission: '-3.00', swap: '-1.10', net: '-84.10' }),
      ]),
    }))
    renderApp('/accounts/1/trades')
    await screen.findByRole('table')
    const [first, second] = rowsOf()

    const a = within(first).getAllByRole('cell')
    expect(a[0]).toHaveTextContent('501')
    expect(a[1]).toHaveTextContent('NAS100')
    expect(a[1]).toHaveAttribute('title', 'NAS100.r')
    expect(a[2]).toHaveTextContent('Buy')
    expect(a[3]).toHaveTextContent('0.10')
    expect(a[4]).toHaveTextContent('4 Mar 2026, 09:05')
    expect(a[5]).toHaveTextContent('4 Mar 2026, 10:30')
    expect(a[6]).toHaveTextContent('+12.00')
    expect(a[7]).toHaveTextContent('-1.75')
    expect(a[8]).toHaveTextContent('+10.25')
    expect(a[6]).toHaveClass('tone-good')

    const b = within(second).getAllByRole('cell')
    expect(b[2]).toHaveTextContent('Sell')
    expect(b[3]).toHaveTextContent('1.50')
    expect(b[6]).toHaveTextContent('-80.00')
    expect(b[7]).toHaveTextContent('-4.10')
    expect(b[8]).toHaveTextContent('-84.10')
    expect(b[8]).toHaveClass('tone-bad')
  })

  it('states the time zone and currency for screen readers', async () => {
    api()
    renderApp('/accounts/1/trades')
    expect(await screen.findByRole('table', { name: 'Closed trades, times in UTC, amounts in ZAR' })).toBeInTheDocument()
  })

  it('sorts by a column: new column newest-first, same column flips', async () => {
    const { lastCall } = api()
    renderApp('/accounts/1/trades')
    const user = userEvent.setup()
    await screen.findByRole('table')
    const header = (name: RegExp) => screen.getByRole('columnheader', { name })

    expect(header(/Closed/)).toHaveAttribute('aria-sort', 'descending')
    expect(header(/Profit/)).toHaveAttribute('aria-sort', 'none')

    await user.click(within(header(/Profit/)).getByRole('button'))
    await waitFor(() => expect(lastCall().get('sort')).toBe('profit'))
    expect(lastCall().get('order')).toBe('desc')
    expect(header(/Profit/)).toHaveAttribute('aria-sort', 'descending')
    expect(header(/Closed/)).toHaveAttribute('aria-sort', 'none')

    await user.click(within(header(/Profit/)).getByRole('button'))
    await waitFor(() => expect(lastCall().get('order')).toBe('asc'))
    expect(header(/Profit/)).toHaveAttribute('aria-sort', 'ascending')

    await user.click(within(header(/Net/)).getByRole('button'))
    await waitFor(() => expect(lastCall().get('sort')).toBe('net'))
    expect(lastCall().get('order')).toBe('desc')
    await user.click(within(header(/Opened/)).getByRole('button'))
    await waitFor(() => expect(lastCall().get('sort')).toBe('open_time'))
  })

  it('filters by result, direction and instrument, and combines them', async () => {
    const { lastCall } = api()
    renderApp('/accounts/1/trades')
    const user = userEvent.setup()
    await screen.findByRole('table')

    await user.click(screen.getByRole('radio', { name: 'Losses' }))
    await waitFor(() => expect(lastCall().get('result')).toBe('loss'))
    await user.click(screen.getByRole('radio', { name: 'Sell' }))
    await waitFor(() => expect(lastCall().get('direction')).toBe('sell'))
    await user.selectOptions(screen.getByLabelText('Instrument'), 'XAUUSD')
    await waitFor(() => expect(lastCall().get('symbol')).toBe('XAUUSD'))
    expect(lastCall().get('result')).toBe('loss')
    expect(lastCall().get('direction')).toBe('sell')

    await user.click(screen.getByRole('radio', { name: 'All results' }))
    await waitFor(() => expect(lastCall().has('result')).toBe(false))
    expect(lastCall().get('direction')).toBe('sell')
    await user.selectOptions(screen.getByLabelText('Instrument'), '')
    await waitFor(() => expect(lastCall().has('symbol')).toBe(false))
  })

  it('offers the instruments that traded in the chosen period', async () => {
    const { calls } = api()
    renderApp('/accounts/1/trades')
    await screen.findByRole('table')
    const options = within(screen.getByLabelText('Instrument')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['All instruments', 'NAS100', 'XAUUSD'])
    const request = calls.find((c) => c.path === '/accounts/1/breakdown')!
    expect(new URLSearchParams(request.search).get('by')).toBe('instrument')
  })

  describe('paging', () => {
    const many = (call: Call) => {
      const q = new URLSearchParams(call.search)
      const offset = Number(q.get('offset'))
      const count = Math.min(50, 120 - offset)
      return { body: tradesPage(Array.from({ length: count }, (_, i) => trade(1000 + offset + i)), 120, offset) }
    }

    it('moves forward and back 50 at a time and says where it is', async () => {
      const { lastCall } = api(many)
      renderApp('/accounts/1/trades')
      const user = userEvent.setup()
      await screen.findByRole('table')
      const next = () => screen.getByRole('button', { name: 'Next' })
      const previous = () => screen.getByRole('button', { name: 'Previous' })

      expect(screen.getByText('Showing 1–50 of 120')).toBeInTheDocument()
      expect(previous()).toBeDisabled()
      expect(next()).toBeEnabled()

      await user.click(next())
      expect(await screen.findByText('Showing 51–100 of 120')).toBeInTheDocument()
      expect(lastCall().get('offset')).toBe('50')
      expect(previous()).toBeEnabled()

      await user.click(next())
      expect(await screen.findByText('Showing 101–120 of 120')).toBeInTheDocument()
      expect(next()).toBeDisabled()
      expect(rowsOf()).toHaveLength(20)

      await user.click(previous())
      expect(await screen.findByText('Showing 51–100 of 120')).toBeInTheDocument()
      expect(lastCall().get('offset')).toBe('50')
    })

    it('goes back to the first page when a filter or the order changes', async () => {
      const { lastCall } = api(many)
      renderApp('/accounts/1/trades')
      const user = userEvent.setup()
      await screen.findByRole('table')

      await user.click(screen.getByRole('button', { name: 'Next' }))
      await screen.findByText('Showing 51–100 of 120')
      await user.click(screen.getByRole('radio', { name: 'Wins' }))
      await waitFor(() => expect(lastCall().get('result')).toBe('win'))
      expect(lastCall().get('offset')).toBe('0')

      await user.click(screen.getByRole('button', { name: 'Next' }))
      await waitFor(() => expect(lastCall().get('offset')).toBe('50'))
      await user.click(within(screen.getByRole('columnheader', { name: /Net/ })).getByRole('button'))
      await waitFor(() => expect(lastCall().get('sort')).toBe('net'))
      expect(lastCall().get('offset')).toBe('0')

      await user.click(screen.getByRole('button', { name: 'Next' }))
      await waitFor(() => expect(lastCall().get('offset')).toBe('50'))
      await user.selectOptions(screen.getByLabelText('Instrument'), 'NAS100')
      await waitFor(() => expect(lastCall().get('symbol')).toBe('NAS100'))
      expect(lastCall().get('offset')).toBe('0')

      await user.click(screen.getByRole('button', { name: 'Next' }))
      await waitFor(() => expect(lastCall().get('offset')).toBe('50'))
      await user.click(screen.getByRole('radio', { name: 'Buy' }))
      await waitFor(() => expect(lastCall().get('direction')).toBe('buy'))
      expect(lastCall().get('offset')).toBe('0')
    })

    it('starts again from page one and clear filters when the period changes', async () => {
      const { lastCall } = api(many)
      renderApp('/accounts/1/trades')
      const user = userEvent.setup()
      await screen.findByRole('table')
      await user.click(screen.getByRole('radio', { name: 'Losses' }))
      await user.click(screen.getByRole('button', { name: 'Next' }))
      await waitFor(() => expect(lastCall().get('offset')).toBe('50'))

      await user.click(screen.getByRole('radio', { name: 'Last 90 days' }))
      await waitFor(() => expect(lastCall().has('closed_from')).toBe(true))
      expect(lastCall().get('offset')).toBe('0')
      expect(lastCall().has('result')).toBe(false)
      expect(screen.getByRole('radio', { name: 'All results' })).toBeChecked()
    })
  })

  it('says when nothing matches, and still shows the filters so they can be changed', async () => {
    api(() => ({ body: tradesPage([], 0) }))
    renderApp('/accounts/1/trades')
    expect(await screen.findByRole('heading', { name: 'No trades match' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('radio', { name: 'Losses' })).toBeInTheDocument()
  })

  it('reports an error and tries again on request', async () => {
    let fail = true
    const { lastCall } = api(() => (fail ? { status: 500, body: { detail: 'Server broke' } } : { body: tradesPage([trade(501)]) }))
    renderApp('/accounts/1/trades')
    const user = userEvent.setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the trades')
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(lastCall().get('offset')).toBe('0')
  })
})
