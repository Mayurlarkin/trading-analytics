import { useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import { useBreakdown, useTrades } from '../api/queries'
import type { Direction, ResultFilter, Trade, TradeSort } from '../api/types'
import { ChipGroup } from '../components/ChipGroup'
import { formatMoney, formatShortDateTime, formatSignedMoney, toNumber } from '../lib/format'
import { usePeriod } from '../lib/usePeriod'
import type { AccountContext } from './AccountLayout'

export const PAGE_SIZE = 50

type ResultChoice = ResultFilter | 'all'
type DirectionChoice = Direction | 'all'

const RESULTS: { value: ResultChoice; label: string }[] = [
  { value: 'all', label: 'All results' },
  { value: 'win', label: 'Wins' },
  { value: 'loss', label: 'Losses' },
  { value: 'breakeven', label: 'Break-even' },
]
const DIRECTIONS: { value: DirectionChoice; label: string }[] = [
  { value: 'all', label: 'Buy and sell' },
  { value: 'buy', label: 'Buy' },
  { value: 'sell', label: 'Sell' },
]

function tone(value: string): string {
  const n = toNumber(value)
  if (n === null || n === 0) return ''
  return n > 0 ? 'tone-good' : 'tone-bad'
}

/** Commission and swap together; both are zero or negative in the API. */
function costs(trade: Trade): string {
  const total = (toNumber(trade.commission) ?? 0) + (toNumber(trade.swap) ?? 0)
  return (Math.round(total * 100) / 100).toFixed(2)
}

interface SortHeaderProps {
  field: TradeSort
  label: string
  sort: TradeSort
  order: 'asc' | 'desc'
  onSort: (field: TradeSort) => void
}

function SortHeader({ field, label, sort, order, onSort }: SortHeaderProps) {
  const active = sort === field
  return (
    <th scope="col" className="num" aria-sort={active ? (order === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="sort-button" onClick={() => onSort(field)}>
        {label}
        <span aria-hidden="true" className="sort-mark">
          {active ? (order === 'asc' ? ' ▲' : ' ▼') : ''}
        </span>
      </button>
    </th>
  )
}

function TradesView() {
  const id = Number(useParams().id)
  const { account } = useOutletContext<AccountContext>()
  const [period] = usePeriod()

  const [result, setResult] = useState<ResultChoice>('all')
  const [direction, setDirection] = useState<DirectionChoice>('all')
  const [symbol, setSymbol] = useState('')
  const [sort, setSort] = useState<TradeSort>('close_time')
  const [order, setOrder] = useState<'asc' | 'desc'>('desc')
  const [offset, setOffset] = useState(0)

  // The list of instruments to choose from is the instrument breakdown for the same period.
  const instruments = useBreakdown(id, 'instrument', period, 'UTC')
  const trades = useTrades(id, {
    period,
    symbol: symbol || undefined,
    direction: direction === 'all' ? undefined : direction,
    result: result === 'all' ? undefined : result,
    sort,
    order,
    limit: PAGE_SIZE,
    offset,
  })

  // Any change of filter or order starts again from the first page.
  function change<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value)
      setOffset(0)
    }
  }
  function onSort(field: TradeSort) {
    if (field === sort) setOrder(order === 'asc' ? 'desc' : 'asc')
    else {
      setSort(field)
      setOrder('desc')
    }
    setOffset(0)
  }

  const page = trades.data
  const from = page && page.total > 0 ? page.offset + 1 : 0
  const to = page ? page.offset + page.items.length : 0
  const refreshing = trades.isPlaceholderData

  return (
    <section aria-label="Trades">
      <div className="filter-row">
        <ChipGroup label="Result" options={RESULTS} value={result} onChange={change(setResult)} />
        <ChipGroup label="Direction" options={DIRECTIONS} value={direction} onChange={change(setDirection)} />
        <label className="select-label">
          Instrument
          <select value={symbol} onChange={(event) => change(setSymbol)(event.target.value)}>
            <option value="">All instruments</option>
            {(instruments.data?.groups ?? []).map((group) => (
              <option key={group.key} value={group.key}>
                {group.key}
              </option>
            ))}
          </select>
        </label>
      </div>

      {trades.isError && (
        <p role="alert" className="error">
          Could not load the trades: {trades.error.message}{' '}
          <button type="button" className="link-button" onClick={() => void trades.refetch()}>
            Try again
          </button>
        </p>
      )}
      {trades.isPending && !trades.isError && <p className="muted">Loading trades…</p>}

      {page && (
        <div className={refreshing ? 'is-refreshing' : undefined} aria-busy={refreshing}>
          {page.total === 0 ? (
            <div className="card empty">
              <h2>No trades match</h2>
              <p>Change the filters or choose a longer period.</p>
            </div>
          ) : (
            <>
              <div className="table-wrap">
                <table className="data-table trades-table">
                  <caption className="visually-hidden">
                    Closed trades, times in UTC, amounts in {account.currency}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Ticket</th>
                      <th scope="col">Instrument</th>
                      <th scope="col">Side</th>
                      <th scope="col" className="num">
                        Lots
                      </th>
                      <SortHeader field="open_time" label="Opened (UTC)" sort={sort} order={order} onSort={onSort} />
                      <SortHeader field="close_time" label="Closed (UTC)" sort={sort} order={order} onSort={onSort} />
                      <SortHeader field="profit" label="Profit" sort={sort} order={order} onSort={onSort} />
                      <th scope="col" className="num">
                        Costs
                      </th>
                      <SortHeader field="net" label="Net" sort={sort} order={order} onSort={onSort} />
                    </tr>
                  </thead>
                  <tbody>
                    {page.items.map((trade) => (
                      <tr key={trade.ticket}>
                        <td>{trade.ticket}</td>
                        <td title={trade.symbol}>{trade.instrument}</td>
                        <td>{trade.direction === 'buy' ? 'Buy' : 'Sell'}</td>
                        <td className="num">{formatMoney(trade.volume)}</td>
                        <td className="num">{formatShortDateTime(trade.open_time)}</td>
                        <td className="num">{formatShortDateTime(trade.close_time)}</td>
                        <td className={`num ${tone(trade.profit)}`}>{formatSignedMoney(trade.profit)}</td>
                        <td className="num">{formatSignedMoney(costs(trade))}</td>
                        <td className={`num ${tone(trade.net)}`}>{formatSignedMoney(trade.net)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <nav className="pager" aria-label="Pages of trades">
                <p className="muted">
                  Showing {from}–{to} of {page.total}
                </p>
                <div>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={page.offset === 0}
                    onClick={() => setOffset(Math.max(0, page.offset - PAGE_SIZE))}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={page.offset + page.items.length >= page.total}
                    onClick={() => setOffset(page.offset + PAGE_SIZE)}
                  >
                    Next
                  </button>
                </div>
              </nav>
            </>
          )}
        </div>
      )}
    </section>
  )
}

/** The trades table. It starts afresh (page, filters) whenever the period changes. */
export function TradesPage() {
  const [period] = usePeriod()
  return <TradesView key={period} />
}
