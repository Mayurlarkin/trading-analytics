import type { Account, ApiKey, Breakdown, BreakdownBy, BreakdownGroup, EquityCurve, ImportResult, Summary, Trade, TradeStats, TradesPage, User } from '../api/types'

// Invented figures (they are not from any real account).
export const ME: User = { id: 1, email: 'trader@example.com', read_only: false }

export const ACCOUNT: Account = {
  id: 1,
  label: 'Demo account',
  broker: 'Example Broker',
  currency: 'ZAR',
  starting_balance: '10000.00',
  is_demo: true,
  server_timezone: 'ny_close',
  trade_count: 9,
  last_close_time: '2026-03-12T12:00:00Z',
}

export const SUMMARY: Summary = {
  currency: 'ZAR',
  closed_from: null,
  closed_until: null,
  starting_balance: '10000.00',
  ending_balance: '9151.38',
  return_pct: '-0.0849',
  stats: {
    trades: 9,
    wins: 5,
    losses: 3,
    breakeven: 1,
    win_rate: '0.5556',
    gross_profit: '456.88',
    gross_loss: '-1305.50',
    net_profit: '-848.62',
    total_commission: '-5.90',
    total_swap: '-13.37',
    profit_factor: '0.3500',
    expectancy: '-94.29',
    average_win: '91.38',
    average_loss: '-326.38',
    payoff_ratio: '0.2800',
    largest_win: '175.00',
    largest_loss: '-992.90',
    longest_win_streak: { count: 2, amount: '225.20' },
    longest_loss_streak: { count: 3, amount: '-6.10' },
    average_holding_seconds: 9001,
  },
  max_drawdown: {
    amount: '1160.32',
    percent: '0.1160',
    peak: '10219.10',
    trough: '9058.78',
    peak_time: '2026-03-04T12:00:00Z',
    trough_time: '2026-03-11T12:00:00Z',
    recovered_time: null,
  },
  max_drawdown_relative: null,
  absolute_drawdown: '941.22',
  recovery_factor: '-0.7314',
}

const NETS = [100, -50, -30, 200, -400, 50, 0, 10, -750]

export function curve(): EquityCurve {
  let balance = 10000
  let peak = balance
  return {
    currency: 'ZAR',
    starting_balance: '10000.00',
    points: NETS.map((net, i) => {
      balance += net
      peak = Math.max(peak, balance)
      return {
        time: new Date(Date.UTC(2026, 2, 4 + i, 12)).toISOString(),
        ticket: 100 + i,
        balance: balance.toFixed(2),
        peak: peak.toFixed(2),
        drawdown: (peak - balance).toFixed(2),
        drawdown_pct: ((peak - balance) / peak).toFixed(4),
      }
    }),
  }
}

/** Stats for one group of a breakdown (invented numbers; override what a test cares about). */
export function groupStats(overrides: Partial<TradeStats> = {}): TradeStats {
  return { ...SUMMARY.stats, ...overrides }
}

export function group(key: string, overrides: Partial<TradeStats> = {}): BreakdownGroup {
  return { key, stats: groupStats(overrides) }
}

const EMPTY: Partial<TradeStats> = {
  trades: 0,
  wins: 0,
  losses: 0,
  breakeven: 0,
  win_rate: null,
  net_profit: '0.00',
  profit_factor: null,
  expectancy: null,
}

export function breakdown(by: BreakdownBy, groups: BreakdownGroup[]): Breakdown {
  return { by, timezone: by === 'instrument' ? null : 'America/New_York', currency: 'ZAR', groups }
}

export const INSTRUMENT_BREAKDOWN = breakdown('instrument', [
  group('NAS100', { trades: 6, net_profit: '320.50', win_rate: '0.6667', profit_factor: '2.1000' }),
  group('XAUUSD', { trades: 3, net_profit: '-1169.12', win_rate: '0.3333', profit_factor: '0.2000' }),
])

export const WEEKDAY_BREAKDOWN = breakdown('weekday', [
  group('Monday', { trades: 4, net_profit: '150.00', win_rate: '0.7500', profit_factor: null }),
  group('Tuesday', { trades: 5, net_profit: '-998.62', win_rate: '0.4000', profit_factor: '0.3000' }),
  group('Wednesday', EMPTY),
])

export function trade(ticket: number, overrides: Partial<Trade> = {}): Trade {
  return {
    ticket,
    symbol: 'NAS100.r',
    instrument: 'NAS100',
    direction: 'buy',
    volume: '0.10',
    open_time: '2026-03-04T09:05:00Z',
    close_time: '2026-03-04T10:30:00Z',
    open_price: '18000.00',
    close_price: '18010.00',
    sl: null,
    tp: null,
    commission: '-1.50',
    swap: '-0.25',
    profit: '12.00',
    net: '10.25',
    strategy_tag: null,
    ...overrides,
  }
}

export function tradesPage(items: Trade[], total = items.length, offset = 0): TradesPage {
  return { total, limit: 50, offset, items }
}

export function importResult(overrides: Partial<ImportResult> = {}): ImportResult {
  return {
    positions_in_report: 12,
    created: 10,
    updated: 2,
    unchanged: 0,
    dry_run: true,
    server_time: 'ny_close',
    report: { currency: 'ZAR', company: 'Example Broker Ltd', account_kind: 'Demo', margin_mode: 'Hedging' },
    warnings: [],
    ...overrides,
  }
}

export const API_KEYS: ApiKey[] = [
  { id: 7, prefix: 'ta_ab12cd34', label: 'MT5 EA', created_at: '2026-03-05T08:00:00Z', revoked_at: null },
  { id: 5, prefix: 'ta_zz99yy88', label: null, created_at: '2026-02-01T08:00:00Z', revoked_at: '2026-02-10T09:00:00Z' },
]
