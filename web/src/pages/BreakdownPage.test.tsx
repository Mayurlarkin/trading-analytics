import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import {
  ACCOUNT,
  INSTRUMENT_BREAKDOWN,
  WEEKDAY_BREAKDOWN,
  breakdown,
  group,
} from '../test/fixtures'
import { HEALTH, mockApi, renderApp, type Call } from '../test/helpers'

function api(onBreakdown: (call: Call) => { body?: unknown; status?: number } = () => ({ body: INSTRUMENT_BREAKDOWN })) {
  const mock = mockApi({
    ...HEALTH,
    'GET /auth/me': { id: 1, email: 'trader@example.com' },
    'GET /accounts/1': ACCOUNT,
    'GET /accounts/1/breakdown': onBreakdown,
  })
  const lastCall = () => new URLSearchParams(mock.calls.filter((c) => c.path === '/accounts/1/breakdown').at(-1)!.search)
  return { ...mock, lastCall }
}

const byWeekday = (call: Call) => {
  const by = new URLSearchParams(call.search).get('by')
  return { body: by === 'weekday' ? WEEKDAY_BREAKDOWN : INSTRUMENT_BREAKDOWN }
}

describe('the breakdown page', () => {
  it('starts with net profit by instrument, without a clock', async () => {
    const { lastCall } = api()
    renderApp('/accounts/1/breakdown')
    expect(await screen.findByRole('img', { name: /Net profit \(ZAR\) by instrument: 2 bars/ })).toBeInTheDocument()
    expect(lastCall().get('by')).toBe('instrument')
    expect(lastCall().has('tz')).toBe(false)
    expect(screen.getByRole('radio', { name: 'Instrument' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Net profit' })).toBeChecked()
    expect(screen.queryByLabelText('Clock')).toBeNull()
    expect(screen.queryByText(/grouped by the time they were opened/)).toBeNull()
  })

  it('lists every group in a table beside the chart, with dashes where there is nothing to average', async () => {
    api(byWeekday)
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')
    await user.click(screen.getByRole('radio', { name: 'Weekday' }))
    await screen.findByRole('rowheader', { name: 'Wednesday' })

    const rows = within(screen.getByRole('table')).getAllByRole('row').slice(1)
    expect(rows.map((r) => within(r).getByRole('rowheader').textContent)).toEqual(['Monday', 'Tuesday', 'Wednesday'])
    const monday = within(rows[0]).getAllByRole('cell').map((c) => c.textContent)
    expect(monday).toEqual(['4', '75.0%', 'No losses', '+150.00', '-94.29'])
    const tuesday = within(rows[1]).getAllByRole('cell')
    expect(tuesday[3]).toHaveTextContent('-998.62')
    expect(tuesday[3]).toHaveClass('tone-bad')
    expect(within(rows[2]).getAllByRole('cell').map((c) => c.textContent)).toEqual(['0', '—', '—', '—', '—'])
  })

  it('asks for the grouping chosen, with a New York clock for the time-based ones', async () => {
    const { lastCall } = api(byWeekday)
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')

    await user.click(screen.getByRole('radio', { name: 'Weekday' }))
    await waitFor(() => expect(lastCall().get('by')).toBe('weekday'))
    expect(lastCall().get('tz')).toBe('America/New_York')
    expect(screen.getByLabelText('Clock')).toHaveValue('America/New_York')
    expect(await screen.findByText(/grouped by the time they were opened, on America\/New_York time/)).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Session' }))
    await waitFor(() => expect(lastCall().get('by')).toBe('session'))
    await user.click(screen.getByRole('radio', { name: 'Hour of day' }))
    await waitFor(() => expect(lastCall().get('by')).toBe('hour'))

    await user.selectOptions(screen.getByLabelText('Clock'), 'UTC')
    await waitFor(() => expect(lastCall().get('tz')).toBe('UTC'))
    expect(lastCall().get('by')).toBe('hour')

    await user.click(screen.getByRole('radio', { name: 'Instrument' }))
    await waitFor(() => expect(lastCall().get('by')).toBe('instrument'))
    expect(lastCall().has('tz')).toBe(false)
    expect(screen.queryByLabelText('Clock')).toBeNull()
  })

  it('always groups sessions on the New York clock and explains the kill zones', async () => {
    const { lastCall } = api(byWeekday)
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')

    await user.click(screen.getByRole('radio', { name: 'Weekday' }))
    await user.selectOptions(await screen.findByLabelText('Clock'), 'UTC')
    await waitFor(() => expect(lastCall().get('tz')).toBe('UTC'))

    await user.click(screen.getByRole('radio', { name: 'Session' }))
    await waitFor(() => expect(lastCall().get('by')).toBe('session'))
    expect(lastCall().get('tz')).toBe('America/New_York')
    expect(screen.queryByLabelText('Clock')).toBeNull()
    expect(screen.getByText(/London 02:00–05:00, New York AM 09:00–11:00, New York PM\s+13:00–15:00/)).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Hour of day' }))
    await waitFor(() => expect(lastCall().get('by')).toBe('hour'))
    expect(screen.queryByText(/Kill zones in New York time/)).toBeNull()
  })

  it('sends the period with the request', async () => {
    const { lastCall } = api()
    renderApp('/accounts/1/breakdown?period=30')
    await screen.findByRole('table')
    expect(lastCall().get('closed_from')).not.toBeNull()
  })

  it('changes the measure without asking the server again', async () => {
    const { calls } = api()
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')
    const before = calls.length

    await user.click(screen.getByRole('radio', { name: 'Win rate' }))
    expect(screen.getByRole('img', { name: /Win rate by instrument/ })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: 'Trades' }))
    expect(screen.getByRole('img', { name: /Number of trades by instrument/ })).toBeInTheDocument()
    expect(calls).toHaveLength(before)
  })

  it('draws bars in proportion to the measure and shows the figure on hover', async () => {
    api()
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')

    const [nas, gold] = screen.getAllByTestId('bar')
    expect(Number(nas.getAttribute('y'))).toBeLessThan(Number(gold.getAttribute('y'))) // 320.50 up, -1169.12 down
    await user.hover(screen.getAllByTestId('bar-hit')[1])
    expect(screen.getByRole('status')).toHaveTextContent('-1,169.12 ZAR')
    expect(screen.getByRole('status')).toHaveTextContent('XAUUSD')
    expect(screen.getByRole('status')).toHaveTextContent('3 trades')

    await user.click(screen.getByRole('radio', { name: 'Trades' }))
    const [six, three] = screen.getAllByTestId('bar')
    expect(Number(six.getAttribute('height'))).toBeCloseTo(Number(three.getAttribute('height')) * 2, 0)
  })

  it('shows the profit factor against a break-even line, and skips groups with no losses', async () => {
    api(byWeekday)
    const { container } = renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')
    await user.click(screen.getByRole('radio', { name: 'Weekday' }))
    await screen.findByRole('rowheader', { name: 'Wednesday' })

    expect(container.querySelector('line.reference')).toBeNull()
    await user.click(screen.getByRole('radio', { name: 'Profit factor' }))
    expect(container.querySelector('line.reference')).not.toBeNull()
    expect(screen.getByText(/Dashed line: profit factor 1.00/)).toBeInTheDocument()
    // Monday has no losses (no ratio) and Wednesday has no trades: only Tuesday gets a bar.
    expect(screen.getAllByTestId('bar')).toHaveLength(1)

    await user.click(screen.getByRole('radio', { name: 'Net profit' }))
    expect(container.querySelector('line.reference')).toBeNull()
    expect(screen.getAllByTestId('bar')).toHaveLength(2) // the empty Wednesday never gets a bar
  })

  it('labels weekdays briefly on the axis and hours as clock times in the tooltip', async () => {
    api((call) => {
      const by = new URLSearchParams(call.search).get('by')
      if (by === 'hour') {
        const hours = Array.from({ length: 24 }, (_, h) => group(String(h).padStart(2, '0'), h === 9 ? { trades: 2 } : { trades: 0, net_profit: '0.00' }))
        return { body: breakdown('hour', hours) }
      }
      return { body: WEEKDAY_BREAKDOWN }
    })
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    await screen.findByRole('table')

    await user.click(screen.getByRole('radio', { name: 'Weekday' }))
    expect(await screen.findByText('Mon')).toBeInTheDocument()
    expect(screen.getByText('Tue')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Hour of day' }))
    await screen.findByRole('rowheader', { name: '23' })
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(25)
    expect(screen.getAllByTestId('bar')).toHaveLength(1)
    await user.hover(screen.getAllByTestId('bar-hit')[9])
    expect(screen.getByRole('status')).toHaveTextContent('09:00')
  })

  it('says when no trade falls in the period', async () => {
    api(() => ({ body: breakdown('instrument', []) }))
    renderApp('/accounts/1/breakdown')
    expect(await screen.findByRole('heading', { name: 'No trades in this period' })).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('radiogroup', { name: 'Group by' })).toBeInTheDocument()
  })

  it('reports an error and tries again on request', async () => {
    let fail = true
    api(() => (fail ? { status: 500, body: { detail: 'Server broke' } } : { body: INSTRUMENT_BREAKDOWN }))
    renderApp('/accounts/1/breakdown')
    const user = userEvent.setup()
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the breakdown')
    fail = false
    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
