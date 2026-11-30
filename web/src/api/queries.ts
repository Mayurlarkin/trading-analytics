import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '../auth/useAuth'
import { periodParams, periodQuery, queryString, type PeriodKey } from '../lib/period'
import type {
  Account,
  AccountCreate,
  Breakdown,
  BreakdownBy,
  Direction,
  EquityCurve,
  ResultFilter,
  Summary,
  TradeSort,
  TradesPage,
  User,
} from './types'

export function useMe() {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['me'],
    queryFn: () => request<User>('/auth/me'),
    enabled: token !== null,
    staleTime: Infinity,
  })
}

export function useAccounts() {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['accounts'],
    queryFn: () => request<Account[]>('/accounts'),
    enabled: token !== null,
  })
}

export function useAccount(id: number) {
  const { request, token } = useAuth()
  return useQuery({
    queryKey: ['accounts', id],
    queryFn: () => request<Account>(`/accounts/${id}`),
    enabled: token !== null && Number.isInteger(id),
  })
}

// While a new period loads, keep showing the previous figures (dimmed by the page)
// instead of blanking the screen.
export function useSummary(id: number, period: PeriodKey) {
  const { request, token } = useAuth()
  const query = periodQuery(period)
  return useQuery({
    queryKey: ['accounts', id, 'summary', query],
    queryFn: () => request<Summary>(`/accounts/${id}/summary${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export function useEquityCurve(id: number, period: PeriodKey) {
  const { request, token } = useAuth()
  const query = periodQuery(period)
  return useQuery({
    queryKey: ['accounts', id, 'equity-curve', query],
    queryFn: () => request<EquityCurve>(`/accounts/${id}/equity-curve${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export function useCreateAccount() {
  const { request } = useAuth()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (payload: AccountCreate) =>
      request<Account>('/accounts', { method: 'POST', json: payload }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['accounts'] }),
  })
}

export function useBreakdown(id: number, by: BreakdownBy, period: PeriodKey, timezone: string) {
  const { request, token } = useAuth()
  // The clock only matters for the groupings that depend on the time of day.
  const query = queryString({ by, ...periodParams(period), tz: by === 'instrument' ? undefined : timezone })
  return useQuery({
    queryKey: ['accounts', id, 'breakdown', query],
    queryFn: () => request<Breakdown>(`/accounts/${id}/breakdown${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}

export interface TradesQuery {
  period: PeriodKey
  symbol?: string
  direction?: Direction
  result?: ResultFilter
  sort: TradeSort
  order: 'asc' | 'desc'
  limit: number
  offset: number
}

export function useTrades(id: number, q: TradesQuery) {
  const { request, token } = useAuth()
  const query = queryString({
    ...periodParams(q.period),
    symbol: q.symbol,
    direction: q.direction,
    result: q.result,
    sort: q.sort,
    order: q.order,
    limit: q.limit,
    offset: q.offset,
  })
  return useQuery({
    queryKey: ['accounts', id, 'trades', query],
    queryFn: () => request<TradesPage>(`/accounts/${id}/trades${query}`),
    enabled: token !== null && Number.isInteger(id),
    placeholderData: keepPreviousData,
  })
}
