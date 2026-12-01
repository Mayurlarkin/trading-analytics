import { useMemo, useState } from 'react'
import { useOutletContext, useParams } from 'react-router-dom'
import { useBreakdown } from '../api/queries'
import type { BreakdownBy, BreakdownGroup } from '../api/types'
import { ChipGroup } from '../components/ChipGroup'
import { BarChart, type Bar } from '../components/charts/BarChart'
import {
  NO_VALUE,
  formatMoney,
  formatPercent,
  formatRatio,
  formatSignedMoney,
  formatTick,
  toNumber,
} from '../lib/format'
import { usePeriod } from '../lib/usePeriod'
import type { AccountContext } from './AccountLayout'

type Measure = 'net_profit' | 'win_rate' | 'profit_factor' | 'trades'

const GROUPINGS: { value: BreakdownBy; label: string }[] = [
  { value: 'instrument', label: 'Instrument' },
  { value: 'session', label: 'Session' },
  { value: 'weekday', label: 'Weekday' },
  { value: 'hour', label: 'Hour of day' },
]
const MEASURES: { value: Measure; label: string }[] = [
  { value: 'net_profit', label: 'Net profit' },
  { value: 'win_rate', label: 'Win rate' },
  { value: 'profit_factor', label: 'Profit factor' },
  { value: 'trades', label: 'Trades' },
]
const CLOCKS = [
  { value: 'America/New_York', label: 'New York' },
  { value: 'UTC', label: 'UTC' },
  { value: 'Africa/Johannesburg', label: 'Johannesburg' },
  { value: 'Europe/London', label: 'London' },
]

function measureValue(group: BreakdownGroup, measure: Measure): number | null {
  // A group with no trades has nothing to draw, whatever the measure.
  if (group.stats.trades === 0) return null
  if (measure === 'trades') return group.stats.trades
  return toNumber(group.stats[measure])
}

function barLabels(by: BreakdownBy, key: string): Pick<Bar, 'label' | 'shortLabel'> {
  if (by === 'weekday') return { label: key, shortLabel: key.slice(0, 3) }
  if (by === 'hour') return { label: `${key}:00`, shortLabel: key }
  return { label: key }
}

function tone(value: string | null): string {
  const n = toNumber(value)
  if (n === null || n === 0) return ''
  return n > 0 ? 'tone-good' : 'tone-bad'
}

export function BreakdownPage() {
  const id = Number(useParams().id)
  const { account } = useOutletContext<AccountContext>()
  const [period] = usePeriod()
  const [by, setBy] = useState<BreakdownBy>('instrument')
  const [measure, setMeasure] = useState<Measure>('net_profit')
  const [clock, setClock] = useState('America/New_York')
  const currency = account.currency

  // The session windows are New York kill zones, so that grouping always uses the New York clock.
  const queryClock = by === 'session' ? 'America/New_York' : clock
  const query = useBreakdown(id, by, period, queryClock)
  const data = query.data
  const refreshing = query.isPlaceholderData

  // The chart shows what the data was grouped by (which can lag behind the chips while loading).
  const shownBy = data?.by ?? by
  const bars = useMemo<Bar[]>(
    () =>
      (data?.groups ?? []).map((group) => {
        const trades = group.stats.trades
        return {
          key: group.key,
          ...barLabels(data?.by ?? 'instrument', group.key),
          value: measureValue(group, measure),
          detail: `${trades} ${trades === 1 ? 'trade' : 'trades'}`,
        }
      }),
    [data, measure],
  )

  const formats: Record<Measure, { value: (v: number) => string; tick: (v: number) => string; title: string }> = {
    net_profit: {
      value: (v) => `${formatSignedMoney(v)} ${currency}`,
      tick: formatTick,
      title: `Net profit (${currency})`,
    },
    win_rate: { value: (v) => formatPercent(v), tick: (v) => formatPercent(v, 0), title: 'Win rate' },
    profit_factor: { value: (v) => formatRatio(v), tick: (v) => formatRatio(v), title: 'Profit factor' },
    trades: { value: (v) => String(v), tick: (v) => String(v), title: 'Number of trades' },
  }
  const format = formats[measure]
  const groupingLabel = GROUPINGS.find((g) => g.value === shownBy)?.label.toLowerCase() ?? ''
  const hasTrades = (data?.groups ?? []).some((g) => g.stats.trades > 0)

  return (
    <section aria-label="Breakdown">
      <div className="filter-row">
        <ChipGroup label="Group by" options={GROUPINGS} value={by} onChange={setBy} />
        <ChipGroup label="Measure" options={MEASURES} value={measure} onChange={setMeasure} />
        {(by === 'weekday' || by === 'hour') && (
          <label className="select-label">
            Clock
            <select value={clock} onChange={(event) => setClock(event.target.value)}>
              {CLOCKS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {by === 'session' && (
        <p className="muted">
          Kill zones in New York time: London 02:00–05:00, New York AM 09:00–11:00, New York PM
          13:00–15:00. Trades opened at any other hour are grouped as Other.
        </p>
      )}

      {query.isError && (
        <p role="alert" className="error">
          Could not load the breakdown: {query.error.message}{' '}
          <button type="button" className="link-button" onClick={() => void query.refetch()}>
            Try again
          </button>
        </p>
      )}
      {query.isPending && !query.isError && <p className="muted">Loading breakdown…</p>}

      {data && (
        <div className={refreshing ? 'is-refreshing' : undefined} aria-busy={refreshing}>
          {!hasTrades ? (
            <div className="card empty">
              <h2>No trades in this period</h2>
              <p>Choose a longer period to see more.</p>
            </div>
          ) : (
            <>
              <BarChart
                title={`${format.title} by ${groupingLabel}`}
                valueLabel={MEASURES.find((m) => m.value === measure)?.label ?? ''}
                bars={bars}
                color="var(--series-1)"
                formatValue={format.value}
                formatTick={format.tick}
                reference={measure === 'profit_factor' ? { value: 1, label: 'profit factor 1.00 (break-even)' } : undefined}
              />
              {data.timezone && (
                <p className="muted small">
                  Trades are grouped by the time they were opened, on {data.timezone} time.
                </p>
              )}

              <div className="table-wrap">
                <table className="data-table">
                  <caption className="visually-hidden">Results by {groupingLabel}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{GROUPINGS.find((g) => g.value === shownBy)?.label}</th>
                      <th scope="col" className="num">Trades</th>
                      <th scope="col" className="num">Win rate</th>
                      <th scope="col" className="num">Profit factor</th>
                      <th scope="col" className="num">Net profit</th>
                      <th scope="col" className="num">Expectancy</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.groups.map((group) => {
                      const { stats } = group
                      const empty = stats.trades === 0
                      return (
                        <tr key={group.key}>
                          <th scope="row">{group.key}</th>
                          <td className="num">{stats.trades}</td>
                          <td className="num">{empty ? NO_VALUE : formatPercent(stats.win_rate)}</td>
                          <td className="num">
                            {empty ? NO_VALUE : stats.profit_factor === null ? 'No losses' : formatRatio(stats.profit_factor)}
                          </td>
                          <td className={`num ${tone(stats.net_profit)}`}>
                            {empty ? NO_VALUE : formatSignedMoney(stats.net_profit)}
                          </td>
                          <td className="num">{empty ? NO_VALUE : formatMoney(stats.expectancy)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
