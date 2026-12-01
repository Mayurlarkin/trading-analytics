// What the API returns. Money arrives as strings ("-1234.50") and ratios as fractions
// ("0.2500" is 25%), so nothing is lost on the way; convert only to display or to draw.

export interface User {
  id: number
  email: string
  /** True for the public demo login: it can look at everything but change nothing. */
  read_only: boolean
}

export interface AuthOptions {
  demo_available: boolean
}

export interface TokenResponse {
  access_token: string
  token_type: 'bearer'
  expires_in: number
}

export interface Account {
  id: number
  label: string
  broker: string | null
  currency: string
  starting_balance: string
  is_demo: boolean
  server_timezone: string | null
  trade_count: number
  last_close_time: string | null
}

export interface AccountCreate {
  label: string
  broker?: string | null
  currency: string
  starting_balance: string
  is_demo: boolean
  server_timezone?: string | null
}

export interface Streak {
  count: number
  amount: string
}

export interface TradeStats {
  trades: number
  wins: number
  losses: number
  breakeven: number
  win_rate: string | null
  gross_profit: string
  gross_loss: string
  net_profit: string
  total_commission: string
  total_swap: string
  profit_factor: string | null
  expectancy: string | null
  average_win: string | null
  average_loss: string | null
  payoff_ratio: string | null
  largest_win: string | null
  largest_loss: string | null
  longest_win_streak: Streak
  longest_loss_streak: Streak
  average_holding_seconds: number | null
}

export interface Drawdown {
  amount: string
  percent: string
  peak: string
  trough: string
  peak_time: string | null
  trough_time: string
  recovered_time: string | null
}

export interface Summary {
  currency: string
  closed_from: string | null
  closed_until: string | null
  starting_balance: string
  ending_balance: string
  return_pct: string | null
  stats: TradeStats
  max_drawdown: Drawdown | null
  max_drawdown_relative: Drawdown | null
  absolute_drawdown: string
  recovery_factor: string | null
}

export interface EquityPoint {
  time: string
  ticket: number
  balance: string
  peak: string
  drawdown: string
  drawdown_pct: string
}

export interface EquityCurve {
  currency: string
  starting_balance: string
  points: EquityPoint[]
}

export type Direction = 'buy' | 'sell'
export type ResultFilter = 'win' | 'loss' | 'breakeven'
export type TradeSort = 'close_time' | 'open_time' | 'profit' | 'net'
export type BreakdownBy = 'instrument' | 'session' | 'weekday' | 'hour'

export interface Trade {
  ticket: number
  symbol: string
  instrument: string
  direction: Direction
  volume: string
  open_time: string
  close_time: string
  open_price: string
  close_price: string
  sl: string | null
  tp: string | null
  commission: string
  swap: string
  profit: string
  net: string
  strategy_tag: string | null
}

export interface TradesPage {
  total: number
  limit: number
  offset: number
  items: Trade[]
}

export interface BreakdownGroup {
  key: string
  stats: TradeStats
}

export interface Breakdown {
  by: BreakdownBy
  timezone: string | null
  currency: string
  groups: BreakdownGroup[]
}

/** Only the fields sent are changed; null clears the broker. */
export interface AccountUpdate {
  label?: string
  broker?: string | null
  currency?: string
  starting_balance?: string
  is_demo?: boolean
  server_timezone?: string
}

export interface ApiKey {
  id: number
  prefix: string
  label: string | null
  created_at: string
  revoked_at: string | null
}

/** Returned once, when a key is issued: the only time `key` (the secret) is ever shown. */
export interface ApiKeyCreated extends ApiKey {
  key: string
}

export interface ImportReportInfo {
  currency: string | null
  company: string | null
  account_kind: string | null
  margin_mode: string | null
}

export interface ImportResult {
  positions_in_report: number
  created: number
  updated: number
  unchanged: number
  dry_run: boolean
  server_time: string
  report: ImportReportInfo
  warnings: string[]
}

/** The API's answer when a report has invalid rows (HTTP 422). */
export interface ImportRejection {
  message: string
  total_errors: number
  errors: { row: number; message: string }[]
}
